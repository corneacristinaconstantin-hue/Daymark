"use strict";

// Each task has its own calendar. Archived records remain in the same data
// structure, so a rename or colour change never loses completion history.
const STORAGE_KEY = "daymark.v1";
const PALETTE = [
    ["Green", "#65B88A"], ["Blue", "#6C9CEB"], ["Purple", "#B28AD9"],
    ["Pink", "#D875A1"], ["Red", "#DB7474"], ["Orange", "#E6A04B"],
    ["Yellow", "#D8BD58"], ["Turquoise", "#55B9B2"], ["Grey", "#929AA3"]
];
const GENERAL_COLOUR = PALETTE[0][1];

const $ = id => document.getElementById(id);
const copy = obj => JSON.parse(JSON.stringify(obj));
const uid = () => globalThis.crypto?.randomUUID?.() ||
    Date.now().toString(36) + "-" + Math.random().toString(36).slice(2);
const activeCategories = task => task.categories.filter(category => !category.archived);
const byId = (task, id) => task.categories.find(c => c.id === id);

let currentDate = new Date();
let currentMonth = currentDate.getMonth();
let currentYear = currentDate.getFullYear();
let storageBlocked = false;
let state = { version: 1, selectedId: null, tasks: [] };
let draft = null;
let dayDraft = null;

function warn(message) {
    $("storage-warning").textContent = message;
    $("storage-warning").hidden = false;
}

// Do not overwrite unknown or damaged saved data.
function validDates(dates) {
    return Array.isArray(dates) && dates.every(d => typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d));
}
// Notes are optional in older saves. Keep the original storage format and key.
function validNotes(notes) {
    return notes === undefined || (notes !== null && typeof notes === "object" &&
        !Array.isArray(notes) && Object.entries(notes).every(([key, note]) =>
            /^\d{4}-\d{2}-\d{2}$/.test(key) && typeof note === "string"));
}
function noteFor(task, key) {
    return task?.notes?.[key] || "";
}
function validState(value) {
    return value && value.version === 1 && Array.isArray(value.tasks) &&
        value.tasks.every(t => t && typeof t.id === "string" &&
            typeof t.name === "string" && typeof t.archived === "boolean" &&
            validDates(t.completedDates) && validNotes(t.notes) && Array.isArray(t.categories) &&
            t.categories.every(c => c && typeof c.id === "string" &&
                typeof c.name === "string" && typeof c.archived === "boolean" &&
                PALETTE.some(p => p[1] === c.color) && validDates(c.completedDates)));
}
try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved !== null) {
        const parsed = JSON.parse(saved);
        if (!validState(parsed)) throw new Error("Unrecognized saved data");
        state = parsed;
    }
} catch (error) {
    storageBlocked = true;
    warn("Daymark could not read your saved data. Tracking changes are disabled to protect it. Try opening the same browser and address again.");
}

// Save the entire new state before updating the UI, so errors do not silently
// make unsaved changes appear permanent.
function commit(change) {
    if (storageBlocked) {
        alert("Saving is unavailable. Your existing saved data has not been overwritten.");
        return false;
    }
    const next = copy(state);
    change(next);
    try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch (error) {
        warn("Your last change was not saved. Make sure browser storage is available and try again.");
        alert("Could not save this change. Your previous data has been kept.");
        return false;
    }
    state = next;
    $("storage-warning").hidden = true;
    render();
    return true;
}

function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
}
function button(text, className, action) {
    const node = el("button", className, text);
    node.type = "button";
    node.addEventListener("click", action);
    return node;
}
function dot(color) {
    const node = el("span", "colour-dot");
    node.style.backgroundColor = color;
    node.setAttribute("aria-hidden", "true");
    return node;
}
function selectedTask() {
    return state.tasks.find(t => t.id === state.selectedId) ||
        state.tasks.find(t => !t.archived) || null;
}
function dateKey(year, month, day) {
    return String(year).padStart(4, "0") + "-" + String(month + 1).padStart(2, "0") + "-" + String(day).padStart(2, "0");
}
function dateLabel(key) {
    const [year, month, day] = key.split("-").map(Number);
    return new Date(year, month - 1, day).toLocaleDateString("en-US", {
        weekday: "long", month: "long", day: "numeric", year: "numeric"
    });
}
function toggleDate(dates, key, checked) {
    return checked ? [...new Set([...dates, key])] : dates.filter(d => d !== key);
}
function historyCount(task) {
    return new Set([...task.completedDates, ...task.categories.flatMap(c => c.completedDates), ...Object.keys(task.notes || {})]).size;
}
function daysText(count) {
    return count + (count === 1 ? " recorded day" : " recorded days");
}
function selectTask(id) {
    if (state.selectedId === id) return true;
    return commit(next => { next.selectedId = id; });
}

function renderTasks() {
    const list = $("task-list");
    list.replaceChildren();
    const tasks = state.tasks.filter(t => !t.archived);
    const selected = selectedTask();
    if (!tasks.length) {
        list.append(el("p", "empty-message", "No active tasks yet. Add a task to start your calendar."));
    }
    tasks.forEach(task => {
        const row = el("div", "task-row");
        const select = button("", "task-select", () => selectTask(task.id));
        select.setAttribute("aria-pressed", String(selected?.id === task.id));
        select.append(el("span", "task-name", task.name));
        const count = activeCategories(task).length;
        select.append(el("span", "task-meta", count ? count + (count === 1 ? " category" : " categories") : "Simple task"));
        const edit = button("Edit", "secondary-btn", () => openTaskEditor(task.id));
        edit.setAttribute("aria-label", "Edit " + task.name);
        row.append(select, edit);
        list.append(row);
    });
}

function dayEntries(task, key) {
    if (!task) return [];
    const entries = [];
    if (task.completedDates.includes(key)) entries.push({ name: "Task completed", color: GENERAL_COLOUR, archived: task.archived });
    task.categories.forEach(c => {
        if (c.completedDates.includes(key)) entries.push({ ...c, archived: c.archived || task.archived });
    });
    return entries;
}

function generateCalendar() {
    const calendarDays = $("calendar-days");
    calendarDays.replaceChildren();
    const task = selectedTask();
    $("calendar-task").textContent = task ? task.name + (task.archived ? " (archived)" : "") : "Calendar";

    const monthDate = new Date(currentYear, currentMonth, 1);
    $("month-year").textContent = monthDate.toLocaleDateString("en-US", { month: "long", year: "numeric" });
    const firstDay = (monthDate.getDay() + 6) % 7;
    const daysInMonth = new Date(currentYear, currentMonth + 1, 0).getDate();
    const today = new Date();
    const todayKey = dateKey(today.getFullYear(), today.getMonth(), today.getDate());

    for (let i = 0; i < firstDay; i++) {
        const empty = el("div", "calendar-day empty");
        empty.setAttribute("aria-hidden", "true");
        calendarDays.append(empty);
    }

    for (let day = 1; day <= daysInMonth; day++) {
        const key = dateKey(currentYear, currentMonth, day);
        const entries = dayEntries(task, key);
        const dayElement = button("", "calendar-day", () => onDateClick(key));
        dayElement.dataset.date = key;
        dayElement.disabled = !task;
        const dayLabel = el("span", "day-label");
        dayLabel.append(el("span", "day-number", day));
        const hasNote = Boolean(noteFor(task, key));
        if (hasNote) {
            const icon = el("span", "day-note-icon");
            icon.setAttribute("aria-hidden", "true");
            dayLabel.append(icon);
        }
        dayElement.append(dayLabel);
        if (key === todayKey) {
            dayElement.classList.add("today");
            dayElement.setAttribute("aria-current", "date");
        }
        if (entries.length) {
            dayElement.classList.add("marked");
            // A single activity tints the date; several activities use a segmented
            // colour bar, keeping the number legible even on a small screen.
            dayElement.style.background = entries.length === 1 ? entries[0].color + "42" : "#eaf1eb";
            const markers = el("span", "day-markers");
            markers.setAttribute("aria-hidden", "true");
            entries.forEach(entry => {
                const marker = el("span");
                marker.style.backgroundColor = entry.color;
                markers.append(marker);
            });
            dayElement.append(markers);
        }
        const description = entries.map(e => e.name + (e.archived ? " (archived)" : "")).join(", ");
        dayElement.setAttribute("aria-label", dateLabel(key) + (description ? ": " + description : ": no activities recorded") + (hasNote ? "; note saved" : ""));
        dayElement.title = (description || dateLabel(key)) + (hasNote ? " · Note saved" : "");
        calendarDays.append(dayElement);
    }
    renderLegend(task);
}

function renderLegend(task) {
    const legend = $("legend");
    const hint = $("calendar-hint");
    legend.replaceChildren();
    if (!task) {
        hint.textContent = "Add a task to mark dates.";
        return;
    }
    const active = activeCategories(task);
    hint.textContent = task.archived ? "Read-only history. Tap a date to view activities and notes." :
        "Tap a date to mark activities or write a note.";
    const items = [];
    if (!active.length && !task.archived || task.completedDates.length) {
        items.push({ name: "Task completed", color: GENERAL_COLOUR, archived: task.archived });
    }
    items.push(...task.categories.filter(c => !c.archived), ...task.categories.filter(c => c.archived));
    items.forEach(item => {
        const label = el("span", "legend-item");
        label.append(dot(item.color), el("span", "", item.name + (item.archived ? " (archived)" : "")));
        legend.append(label);
    });
    const noteLegend = el("span", "legend-item");
    const noteIcon = el("span", "day-note-icon");
    noteIcon.setAttribute("aria-hidden", "true");
    noteLegend.append(noteIcon, el("span", "", "Note saved"));
    legend.append(noteLegend);
}
function render() {
    renderTasks();
    generateCalendar();
}

function moveMonth(offset) {
    const date = new Date(currentYear, currentMonth + offset, 1);
    currentYear = date.getFullYear();
    currentMonth = date.getMonth();
    generateCalendar();
}
$("prev-month").addEventListener("click", () => moveMonth(-1));
$("next-month").addEventListener("click", () => moveMonth(1));
$("today-btn").addEventListener("click", () => {
    const today = new Date();
    currentYear = today.getFullYear();
    currentMonth = today.getMonth();
    generateCalendar();
});

// TASK EDITOR — edits stay in a draft until Save is pressed.
function openTaskEditor(id = null) {
    const existing = state.tasks.find(t => t.id === id && !t.archived);
    draft = existing ? copy(existing) : { id: uid(), name: "", archived: false, completedDates: [], categories: [], notes: {} };
    draft.isNew = !existing;
    $("task-dialog-title").textContent = existing ? "Edit task" : "New task";
    $("task-name").value = draft.name;
    $("task-error").hidden = true;
    $("archive-task-btn").hidden = !existing;
    renderEditor();
    $("task-dialog").showModal();
    $("task-name").focus();
}
function renderEditor() {
    const editor = $("category-editor");
    editor.replaceChildren();
    draft.categories.filter(c => !c.archived).forEach(category => {
        const card = el("div", "category-card");
        const top = el("div", "category-top");
        const input = el("input");
        input.type = "text";
        input.maxLength = 60;
        input.placeholder = "Subcategory name";
        input.setAttribute("aria-label", "Subcategory name");
        input.value = category.name;
        input.required = true;
        input.addEventListener("input", () => { category.name = input.value; });
        const archive = button(category.isNew ? "Remove" : "Archive", "danger-text", () => {
            if (category.isNew) {
                draft.categories = draft.categories.filter(c => c.id !== category.id);
            } else {
                category.archived = true;
            }
            renderEditor();
        });
        top.append(input, archive);
        card.append(top);

        const palette = el("fieldset", "palette");
        const label = el("legend", "", "Colour: " + PALETTE.find(p => p[1] === category.color)[0]);
        palette.append(label);
        PALETTE.forEach(([name, color]) => {
            const choice = button("", "colour-choice", () => {
                category.color = color;
                label.textContent = "Colour: " + name;
                [...palette.querySelectorAll("button")].forEach(b => b.setAttribute("aria-pressed", String(b === choice)));
            });
            choice.setAttribute("aria-label", name);
            choice.setAttribute("aria-pressed", String(color === category.color));
            choice.title = name;
            const swatch = el("span", "swatch");
            swatch.style.backgroundColor = color;
            choice.append(swatch);
            palette.append(choice);
        });
        card.append(palette);
        editor.append(card);
    });

    const archived = $("draft-archived");
    archived.replaceChildren();
    const archivedCategories = draft.categories.filter(c => c.archived);
    archived.hidden = !archivedCategories.length;
    if (archivedCategories.length) {
        archived.append(el("p", "", "Archived subcategories (history kept)"));
        archivedCategories.forEach(c => {
            const row = el("div", "draft-archive-row");
            row.append(el("span", "", c.name || "Unnamed"),
                button("Restore", "subtle-btn", () => { c.archived = false; renderEditor(); }));
            archived.append(row);
        });
    }
}
$("add-task-btn").addEventListener("click", () => openTaskEditor());
$("add-category-btn").addEventListener("click", () => {
    if (!draft) return;
    const used = new Set(activeCategories(draft).map(c => c.color));
    const available = PALETTE.find(p => !used.has(p[1])) || PALETTE[0];
    draft.categories.push({ id: uid(), name: "", color: available[1], archived: false, completedDates: [], isNew: true });
    renderEditor();
    $("category-editor").querySelector(".category-card:last-child input")?.focus();
});
function taskError(message) {
    $("task-error").textContent = message;
    $("task-error").hidden = false;
}
$("task-form").addEventListener("submit", event => {
    event.preventDefault();
    if (!draft) return;
    const name = $("task-name").value.trim();
    if (!name) return taskError("Enter a task name.");
    if (state.tasks.some(t => !t.archived && t.id !== draft.id && t.name.toLowerCase() === name.toLowerCase())) {
        return taskError("An active task already has that name.");
    }
    const categories = draft.categories.map(c => {
        const result = { ...c, name: c.name.trim() };
        delete result.isNew;
        return result;
    });
    const names = categories.filter(c => !c.archived).map(c => c.name.toLowerCase());
    if (names.some(n => !n)) return taskError("Enter a name for every active subcategory.");
    if (new Set(names).size !== names.length) return taskError("Use a different name for each active subcategory.");
    const task = { id: draft.id, name, archived: false, completedDates: draft.completedDates, categories, notes: draft.notes || {} };
    if (commit(next => {
        if (draft.isNew) next.tasks.push(task);
        else next.tasks = next.tasks.map(t => t.id === task.id ? task : t);
        next.selectedId = task.id;
    })) $("task-dialog").close();
});
$("archive-task-btn").addEventListener("click", () => {
    if (!draft || draft.isNew) return;
    if (!confirm("Archive this task and keep all its saved history? Unsaved edits will be discarded.")) return;
    if (commit(next => {
        next.tasks.find(t => t.id === draft.id).archived = true;
        next.selectedId = next.tasks.find(t => !t.archived)?.id ?? null;
    })) $("task-dialog").close();
});
$("task-dialog").addEventListener("close", () => { draft = null; });

// DAILY TRACKING
function onDateClick(key) {
    const task = selectedTask();
    if (task) openDay(task, key);
}
function activityOption(name, color, checked, inputKey, readonly = false) {
    const row = el(readonly ? "div" : "label", "activity-option" + (readonly ? " readonly" : ""));
    row.append(dot(color), el("span", "activity-name", name));
    if (readonly) {
        row.append(el("span", "archive-label", "Recorded"));
    } else {
        const checkbox = el("input");
        checkbox.type = "checkbox";
        checkbox.checked = checked;
        checkbox.dataset.activity = inputKey;
        row.append(checkbox);
    }
    return row;
}
function openDay(task, key) {
    dayDraft = { taskId: task.id, key };
    $("day-dialog-title").textContent = dateLabel(key);
    $("day-task-name").textContent = task.name + (task.archived ? " (archived)" : "");
    const options = $("day-options");
    options.replaceChildren();
    if (task.archived) {
        const entries = dayEntries(task, key);
        if (!entries.length) options.append(el("p", "muted", "No activities recorded on this day."));
        entries.forEach(entry => options.append(activityOption(entry.name, entry.color, true, "", true)));
    } else {
        const active = activeCategories(task);
        if (active.length) {
            options.append(el("p", "muted", "Select the activities completed on this date."));
            active.forEach(c => options.append(activityOption(c.name, c.color, c.completedDates.includes(key), c.id)));
            // A task may have been used without categories before. Preserve its
            // old checkmarks, with the option to uncheck those particular dates.
            if (task.completedDates.includes(key)) {
                options.append(activityOption("Task completed (earlier record)", GENERAL_COLOUR, true, "general"));
            }
        } else {
            options.append(activityOption("Task completed", GENERAL_COLOUR, task.completedDates.includes(key), "general"));
        }
        const history = task.categories.filter(c => c.archived && c.completedDates.includes(key));
        if (history.length) {
            options.append(el("h3", "history-heading", "Archived activities"));
            history.forEach(c => options.append(activityOption(c.name, c.color, true, "", true)));
        }
    }
    const noteInput = $("day-note");
    noteInput.value = noteFor(task, key);
    noteInput.readOnly = task.archived;
    noteInput.placeholder = task.archived ? "No note saved." : "Anything you want to remember about this day?";
    $("day-save").hidden = task.archived;
    $("day-cancel").textContent = task.archived ? "Close" : "Cancel";
    $("day-dialog").showModal();
}
$("day-form").addEventListener("submit", event => {
    event.preventDefault();
    if (!dayDraft) return;
    const { taskId, key } = dayDraft;
    const task = state.tasks.find(t => t.id === taskId);
    if (!task || task.archived) return;
    const changes = [...$("day-options").querySelectorAll("input[type=checkbox]")].map(input => ({
        id: input.dataset.activity, checked: input.checked
    }));
    const note = $("day-note").value.trim();
    if (commit(next => {
        const t = next.tasks.find(item => item.id === taskId);
        if (!t.notes) t.notes = {};
        if (note) t.notes[key] = note;
        else delete t.notes[key];
        changes.forEach(change => {
            if (change.id === "general") {
                t.completedDates = toggleDate(t.completedDates, key, change.checked);
            } else {
                const category = byId(t, change.id);
                if (category && !category.archived) category.completedDates = toggleDate(category.completedDates, key, change.checked);
            }
        });
    })) $("day-dialog").close();
});
$("day-dialog").addEventListener("close", () => { dayDraft = null; });

// ARCHIVE — only the explicit permanent-delete buttons erase stored records.
function viewHistory(taskId) {
    if (selectTask(taskId)) $("archive-dialog").close();
}
function restoreTask(task) {
    if (state.tasks.some(t => !t.archived && t.name.toLowerCase() === task.name.toLowerCase())) {
        alert("An active task already has this name. Rename it first if you want to restore the archived task.");
        return;
    }
    if (commit(next => {
        next.tasks.find(t => t.id === task.id).archived = false;
        next.selectedId = task.id;
    })) renderArchive();
}
function deleteTask(task) {
    if (!confirm('Permanently delete "' + task.name + '" and all of its recorded dates and daily notes? This cannot be undone.')) return;
    if (commit(next => {
        next.tasks = next.tasks.filter(t => t.id !== task.id);
        if (next.selectedId === task.id) next.selectedId = next.tasks.find(t => !t.archived)?.id ?? null;
    })) renderArchive();
}
function restoreCategory(task, category) {
    if (task.archived) return;
    if (task.categories.some(c => !c.archived && c.name.toLowerCase() === category.name.toLowerCase())) {
        alert("An active subcategory already has this name. Rename it first.");
        return;
    }
    if (commit(next => {
        byId(next.tasks.find(t => t.id === task.id), category.id).archived = false;
    })) renderArchive();
}
function deleteCategory(task, category) {
    if (!confirm('Permanently delete "' + category.name + '" and all of its recorded dates? This cannot be undone.')) return;
    if (commit(next => {
        const t = next.tasks.find(t => t.id === task.id);
        t.categories = t.categories.filter(c => c.id !== category.id);
    })) renderArchive();
}
function renderArchive() {
    const list = $("archive-list");
    list.replaceChildren();
    const archiveTasks = state.tasks.filter(t => t.archived || t.categories.some(c => c.archived));
    if (!archiveTasks.length) {
        list.append(el("p", "empty-message", "Nothing archived yet."));
        return;
    }
    archiveTasks.forEach(task => {
        const group = el("section", "archive-group");
        group.append(el("h3", "", task.name + (task.archived ? " (archived task)" : "")));
        if (task.archived) {
            const item = el("div", "archived-row");
            item.append(el("p", "muted", daysText(historyCount(task)) + " · " + task.categories.length + " subcategories"));
            const actions = el("div", "archive-actions");
            actions.append(button("View calendar", "secondary-btn", () => viewHistory(task.id)),
                button("Restore task", "subtle-btn", () => restoreTask(task)),
                button("Delete permanently", "danger-text", () => deleteTask(task)));
            item.append(actions);
            group.append(item);
        }
        task.categories.filter(c => c.archived).forEach(category => {
            const item = el("div", "archived-row");
            const name = el("p", "archived-name");
            name.append(dot(category.color), el("span", "", category.name));
            item.append(name, el("p", "muted", daysText(category.completedDates.length)));
            const actions = el("div", "archive-actions");
            actions.append(button("View calendar", "secondary-btn", () => viewHistory(task.id)));
            if (!task.archived) actions.append(button("Restore", "subtle-btn", () => restoreCategory(task, category)));
            actions.append(button("Delete permanently", "danger-text", () => deleteCategory(task, category)));
            item.append(actions);
            group.append(item);
        });
        list.append(group);
    });
}
$("archive-btn").addEventListener("click", () => {
    renderArchive();
    $("archive-dialog").showModal();
});
document.querySelectorAll("[data-close]").forEach(close => {
    close.addEventListener("click", () => $(close.dataset.close).close());
});

render();

// The PWA can be installed when served from a secure origin (HTTPS or localhost).
// It still works as a normal web page without service-worker support.
if ("serviceWorker" in navigator && window.isSecureContext && location.protocol !== "file:") {
    window.addEventListener("load", () => {
        navigator.serviceWorker.register("./service-worker.js", { updateViaCache: "none" }).catch(error => {
            console.warn("Offline installation is not available:", error);
        });
    });
}
