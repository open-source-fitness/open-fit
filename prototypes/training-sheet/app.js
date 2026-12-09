"use strict";

// Adapted from the repository's sample workout service. Changes last until reload.
const catalog = [
  { id: "bench", name: "Bench press", muscle: "Chest", equipment: "Barbell" },
  { id: "row", name: "Dumbbell row", muscle: "Back", equipment: "Dumbbell" },
  { id: "squat", name: "Back squat", muscle: "Quads", equipment: "Barbell" },
  { id: "rdl", name: "Romanian deadlift", muscle: "Hamstrings", equipment: "Barbell" },
];
const exercise = (id, sets) => ({ ...catalog.find((item) => item.id === id), sets });
const templates = [
  { id: "upper", title: "Upper body", description: "", exercises: [
    exercise("bench", [{ reps: 8, weight: 95 }, { reps: 8, weight: 115 }, { reps: 8, weight: 115 }]),
    exercise("row", [{ reps: 10, weight: 35 }, { reps: 10, weight: 35 }]),
  ] },
  { id: "lower", title: "Lower body", description: "", exercises: [
    exercise("squat", [{ reps: 5, weight: 135 }, { reps: 5, weight: 135 }, { reps: 5, weight: 135 }]),
    exercise("rdl", [{ reps: 10, weight: 95 }, { reps: 10, weight: 95 }]),
  ] },
];

function sessionFrom(template) {
  const session = structuredClone(template);
  for (const item of session.exercises) {
    item.sets = item.sets.map((set) => ({ ...set, actualReps: set.reps, actualWeight: set.weight }));
  }
  return session;
}

const history = [
  { ...sessionFrom(templates[0]), id: "upper-nov-06", date: "2026-11-06" },
  { ...sessionFrom(templates[1]), id: "lower-nov-04", date: "2026-11-04" },
];
history[0].exercises[0].sets[2].actualReps = 6;
history[1].exercises.pop();

const screen = document.querySelector("#screen");
const nav = document.querySelector(".navigation");
const dialog = document.querySelector("#confirm");
const deviceTheme = matchMedia("(prefers-color-scheme: dark)");
const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeZone: "UTC" });
let selectedTemplate = templates[0].id;
let selectedSession = history[0].id;
let draft = null;
let activeSession = null;
let appearance = "System";
let nextId = 1;

const paths = {
  templates: 'M4 5h16v14H4zM8 9h8m-8 4h8m-8 3h4',
  history: 'M12 7v5l3 2M4 12a8 8 0 1 0 2-5.3L4 9m0-5v5h5',
  account: 'M12 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7Zm-7 9v-2a4 4 0 0 1 4-4h6a4 4 0 0 1 4 4v2',
  session: 'M2 12h4l3-6 4 12 3-6h6',
  plus: 'M12 5v14M5 12h14',
  next: 'm10 6 6 6-6 6',
  up: 'm6 14 6-6 6 6',
  down: 'm6 10 6 6 6-6',
  remove: 'M6 12h12',
  play: 'm8 5 11 7-11 7z',
};

const icon = (name) => `<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor"
  stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${paths[name]}"/></svg>`;

const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (character) =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character]);
const count = (number, word) => `${number} ${word}${number === 1 ? "" : "s"}`;
const exerciseCount = (item) => count(item.exercises.length, "exercise");
const setCount = (item) => count(item.exercises.reduce((sum, exercise) => sum + exercise.sets.length, 0), "set");
const displayDate = (date) => dateFormat.format(new Date(date));
const current = (selected) => selected ? 'aria-current="page"' : "";
const button = (action, label, variant = "", attributes = "") =>
  `<button type="button" class="button ${variant}" data-action="${action}" ${attributes}>${label}</button>`;

function route() {
  return location.hash.slice(1).split("/");
}

function navigation(page) {
  const destinations = [["templates", "Templates"], ["history", "History"], ["account", "Account"]];
  if (activeSession) destinations.splice(1, 0, ["session", "Workout"]);
  return destinations.map(([key, label]) => `<a class="nav-link" href="#${key}" ${current(key === page)}>
    ${icon(key)}${label}</a>`).join("");
}

function rail(title, description, action, items, type, selection) {
  const list = items.map((item) => `<li>
    <a class="index-item" href="#${type}/${item.id}" ${current(item.id === selection)}>
      <div><strong>${escapeHtml(item.title)}</strong>
        <span class="muted">${type === "history" ? displayDate(item.date) : exerciseCount(item)}</span></div>
      ${icon("next")}
    </a>
  </li>`).join("");

  return `<aside class="rail">
    <div class="rail-header"><h1 tabindex="-1">${title}</h1><p class="muted">${description}</p></div>
    ${action}
    ${list ? `<ul class="index-list">${list}</ul>` : ""}
  </aside>`;
}

function sheet(title, subtitle, action, contents) {
  return `<section class="sheet" aria-labelledby="sheet-title">
    <header class="sheet-heading">
      <div><h2 id="sheet-title" tabindex="-1">${escapeHtml(title)}</h2>${subtitle ? `<p class="muted">${subtitle}</p>` : ""}</div>
      ${action}
    </header>${contents}
  </section>`;
}

function table(name, headers, rows) {
  return `<table class="set-table">
    <caption class="visually-hidden">${escapeHtml(name)}</caption>
    <thead><tr>${headers.map((header) => `<th scope="col">${header}</th>`).join("")}</tr></thead>
    <tbody>${rows.map((row, index) => `<tr><th scope="row">${index + 1}</th>${row}</tr>`).join("")}</tbody>
  </table>`;
}

function readSets(item, historyMode) {
  const headers = historyMode ? ["Set", "Target (lb)", "Recorded (lb)"] : ["Set", "Reps", "Weight (lb)"];
  const rows = item.sets.map((set) => historyMode
    ? `<td>${set.reps} × ${set.weight}</td><td class="recorded">${set.actualReps} × ${set.actualWeight}</td>`
    : `<td>${set.reps}</td><td>${set.weight}</td>`);
  return `<div class="sheet-section">
    <div class="section-heading"><h3>${item.name}</h3>
      <span class="muted">${historyMode ? count(item.sets.length, "set") : item.equipment}</span></div>
    ${table(`${item.name} ${historyMode ? "recorded sets" : "planned sets"}`, headers, rows)}
  </div>`;
}

function templateSheet(template) {
  if (!template) {
    return sheet("Your first template", "", "", '<div class="empty"><p>Create a template to save exercises and planned sets for a future workout.</p></div>');
  }
  const actions = `<div class="actions">
    ${button("edit", "Edit template", "secondary")}
    ${button("start", activeSession ? "Resume workout" : `${icon("play")} Start workout`, "primary")}
  </div>`;
  const description = template.description ? `<p class="sheet-description">${escapeHtml(template.description)}</p>` : "";
  return sheet(template.title, `${exerciseCount(template)} / ${setCount(template)}`, actions,
    description + template.exercises.map((item) => readSets(item, false)).join(""));
}

function historySheet(session) {
  return sheet(session.title, `${displayDate(session.date)} / ${setCount(session)}`, "",
    '<p class="sheet-description muted">Entries show reps × weight in pounds.</p>' +
    session.exercises.map((item) => readSets(item, true)).join(""));
}

function numericInput(item, set, exerciseIndex, setIndex, key, label, minimum, step) {
  return `<input type="number" required min="${minimum}" step="${step}" inputmode="${step === 1 ? "numeric" : "decimal"}"
    aria-label="${item.name}, set ${setIndex + 1}, ${label}"
    data-exercise="${exerciseIndex}" data-set="${setIndex}" data-field="${key}" value="${escapeHtml(set[key])}">`;
}

function editSets(item, exerciseIndex, sessionMode) {
  const rows = item.sets.map((set, setIndex) => {
    const reps = numericInput(item, set, exerciseIndex, setIndex, sessionMode ? "actualReps" : "reps", "reps", sessionMode ? 0 : 1, 1);
    const weight = numericInput(item, set, exerciseIndex, setIndex, sessionMode ? "actualWeight" : "weight", "weight in pounds", 0, "any");
    const extraCell = sessionMode
      ? `<td class="muted">${set.reps} × ${set.weight}</td>`
      : `<td class="remove-cell">${button("remove-set", icon("remove"), "icon-button",
          `data-exercise="${exerciseIndex}" data-set="${setIndex}" aria-label="Remove set ${setIndex + 1} from ${item.name}" ${item.sets.length === 1 ? "disabled" : ""}`)}</td>`;
    return `<td class="editable-cell">${reps}</td><td class="editable-cell">${weight}</td>${extraCell}`;
  });

  const move = (direction, label, disabled) => button(`move-${direction}`, icon(direction), "icon-button",
    `data-exercise="${exerciseIndex}" aria-label="Move ${item.name} ${label}" ${disabled ? "disabled" : ""}`);
  const controls = sessionMode ? "" : `<div class="actions">
    ${move("up", "up", exerciseIndex === 0)}
    ${move("down", "down", exerciseIndex === draft.exercises.length - 1)}
    ${button("remove-exercise", "Remove", "", `data-exercise="${exerciseIndex}" aria-label="Remove ${item.name}"`)}
  </div>`;
  return `<div class="sheet-section" id="exercise-${exerciseIndex}">
    <div class="section-heading"><h3>${item.name}</h3>${controls}</div>
    ${table(item.name, ["Set", "Reps", "Weight (lb)", sessionMode ? "Target" : '<span class="visually-hidden">Remove set</span>'], rows)}
    ${sessionMode ? "" : button("add-set", `${icon("plus")} Add set`, "", `data-exercise="${exerciseIndex}"`)}
  </div>`;
}

function catalogResults(query = "") {
  const results = catalog.filter((item) =>
    `${item.name} ${item.muscle} ${item.equipment}`.toLowerCase().includes(query.trim().toLowerCase()));
  return results.length ? results.map((item) => `<li class="index-item">
    <div><strong>${item.name}</strong><span class="muted">${item.muscle} / ${item.equipment}</span></div>
    ${button("add-exercise", "Add", "secondary", `data-catalog="${item.id}" aria-label="Add ${item.name}"`)}
  </li>`).join("") : '<li class="empty">No exercises match. Try a name, muscle, or equipment.</li>';
}

function draftSheet() {
  return sheet(draft.id ? "Edit template" : "New template", "", "", `
    <form id="draft-form">
      <div class="sheet-section">
        <div class="field"><label for="template-name">Template name (required)</label>
          <input id="template-name" name="title" required maxlength="80" value="${escapeHtml(draft.title)}"></div>
        <div class="field"><label for="template-description">Description (optional)</label>
          <textarea id="template-description" name="description" maxlength="500">${escapeHtml(draft.description)}</textarea></div>
      </div>
      ${draft.exercises.map((item, index) => editSets(item, index, false)).join("")}
      <div class="sheet-section">
        <h3>Exercise catalog</h3>
        <div class="field"><label for="exercise-search">Search exercises</label>
          <input id="exercise-search" type="search" value="${escapeHtml(draft.query)}"></div>
        <ul class="index-list catalog" id="catalog-results">${catalogResults(draft.query)}</ul>
      </div>
      <div class="sheet-footer">
        <div class="actions">
          <button class="button primary">Save template</button>
          ${button("cancel-edit", "Cancel", "secondary")}
          ${draft.id ? button("delete", "Delete template", "danger") : ""}
        </div>
        <p class="error" role="alert"></p>
      </div>
    </form>`);
}

function sessionSheet() {
  return sheet(activeSession.title, `${exerciseCount(activeSession)} / ${setCount(activeSession)}`, "", `
    <form id="session-form">
      <p class="sheet-description">Enter the reps and weight you actually lifted. Targets are filled in to start.</p>
      ${activeSession.exercises.map((item, index) => editSets(item, index, true)).join("")}
      <div class="sheet-footer actions">
        <button class="button primary">Finish workout</button>
        ${button("stop", "Discard workout", "danger")}
      </div>
    </form>`);
}

function accountSheet() {
  return sheet("Appearance", "", "", `<div class="sheet-section">
    <p>Choose how LibreLift looks on this device.</p>
    <fieldset><legend>Theme</legend>
      ${["System", "Light", "Dark"].map((option) => `<label class="appearance-option">
        <input type="radio" name="appearance" value="${option}" ${appearance === option ? "checked" : ""}> ${option}
      </label>`).join("")}
    </fieldset>
  </div>`);
}

function render(focusSelector) {
  const [page, id] = route();
  let list;
  let detail;

  if (page === "history") {
    const session = history.find((item) => item.id === (id || selectedSession)) ?? history[0];
    selectedSession = session.id;
    list = rail("History", "Review completed workouts.", "", history, "history", session.id);
    detail = historySheet(session);
  } else if (page === "account") {
    list = rail("Account", "Sample data and changes reset on reload.", "", [], "", "");
    detail = accountSheet();
  } else if (page === "session" && activeSession) {
    list = rail("Workout", "Record your sets as you go.", "", [], "", "");
    detail = sessionSheet();
  } else {
    const template = templates.find((item) => item.id === (id || selectedTemplate)) ?? templates[0];
    selectedTemplate = template?.id ?? "";
    const newAction = draft ? button("resume-edit", "Resume draft", "secondary")
      : button("new", `${icon("plus")} New template`, "secondary");
    list = rail("Templates", "Plan and reuse your workouts.", newAction, templates, "templates", template?.id);
    detail = page === "draft" && draft ? draftSheet() : templateSheet(template);
  }

  const navPage = ["account", "history"].includes(page) || (page === "session" && activeSession) ? page : "templates";
  if (nav.dataset.active !== navPage || nav.dataset.workout !== String(Boolean(activeSession))) {
    nav.innerHTML = navigation(navPage);
    nav.dataset.active = navPage;
    nav.dataset.workout = String(Boolean(activeSession));
  }
  nav.hidden = false;
  screen.innerHTML = `<div class="workspace">${list}${detail}</div>`;
  if (focusSelector) screen.querySelector(focusSelector)?.focus();
}

function go(hash) {
  if (location.hash === hash) render("#sheet-title");
  else location.hash = hash;
}

function confirmAction(title, message, label, onConfirm) {
  dialog.querySelector("#confirm-title").textContent = title;
  dialog.querySelector("#confirm-message").textContent = message;
  dialog.querySelector("#confirm-action").textContent = label;
  dialog.returnValue = "cancel";
  dialog.addEventListener("close", () => {
    if (dialog.returnValue === "confirm") onConfirm();
  }, { once: true });
  dialog.showModal();
}

function applyAppearance() {
  const dark = appearance === "Dark" || (appearance === "System" && deviceTheme.matches);
  document.documentElement.dataset.theme = dark ? "dark" : "light";
}

screen.addEventListener("click", (event) => {
  const control = event.target.closest("button[data-action]");
  if (!control) return;
  const { action, exercise: exerciseIndex, set: setIndex, catalog: catalogId } = control.dataset;
  const template = templates.find((item) => item.id === selectedTemplate);
  const redraw = (index, targetAction) => {
    const selector = index === undefined ? "#exercise-search" :
      `#exercise-${index} ${targetAction ? `[data-action="${targetAction}"]:not(:disabled)` : "input"}`;
    render(selector);
    if (!screen.contains(document.activeElement)) screen.querySelector(`#exercise-${index} input`)?.focus();
  };

  switch (action) {
    case "new":
      draft = { title: "", description: "", exercises: [], query: "" };
      go("#draft");
      break;
    case "edit":
      if (draft && draft.id !== template.id) {
        confirmAction("Replace draft?", "Open this template for editing and discard your current draft.", "Replace draft", () => {
          draft = { ...structuredClone(template), query: "" };
          go("#draft");
        });
        break;
      }
      draft ??= { ...structuredClone(template), query: "" };
      go("#draft");
      break;
    case "resume-edit":
      go("#draft");
      break;
    case "cancel-edit":
      confirmAction("Discard draft?", "Changes to this template will be lost.", "Discard draft", () => {
        draft = null;
        go("#templates");
      });
      break;
    case "delete":
      confirmAction("Delete template?", `Delete “${templates.find((item) => item.id === draft.id).title}” from your templates?`, "Delete template", () => {
        templates.splice(templates.findIndex((item) => item.id === draft.id), 1);
        draft = null;
        go("#templates");
      });
      break;
    case "add-exercise":
      draft.exercises.push(exercise(catalogId, [{ reps: 8, weight: 0 }]));
      redraw(draft.exercises.length - 1);
      break;
    case "remove-exercise":
      draft.exercises.splice(Number(exerciseIndex), 1);
      redraw(draft.exercises[exerciseIndex] ? exerciseIndex : undefined);
      break;
    case "move-up":
    case "move-down": {
      const from = Number(exerciseIndex);
      const to = from + (action === "move-up" ? -1 : 1);
      const [item] = draft.exercises.splice(from, 1);
      draft.exercises.splice(to, 0, item);
      redraw(to, action);
      break;
    }
    case "add-set": {
      const sets = draft.exercises[exerciseIndex].sets;
      sets.push({ ...sets.at(-1) });
      render(`#exercise-${exerciseIndex} [data-set="${sets.length - 1}"][data-field="reps"]`);
      break;
    }
    case "remove-set":
      draft.exercises[exerciseIndex].sets.splice(Number(setIndex), 1);
      redraw(exerciseIndex);
      break;
    case "start":
      activeSession ??= sessionFrom(template);
      go("#session");
      break;
    case "stop":
      confirmAction("Discard workout?", "Recorded sets from this workout will be lost.", "Discard workout", () => {
        activeSession = null;
        go("#templates");
      });
      break;
  }
});

screen.addEventListener("input", ({ target }) => {
  if (target.name === "appearance") {
    appearance = target.value;
    applyAppearance();
    return;
  }
  if (target.id === "exercise-search") {
    draft.query = target.value;
    screen.querySelector("#catalog-results").innerHTML = catalogResults(draft.query);
    return;
  }
  const form = target.form;
  if (!form) return;
  const { exercise, set, field } = target.dataset;
  const record = form.id === "draft-form" ? draft : activeSession;
  if (field) record.exercises[exercise].sets[set][field] = target.value;
  else record[target.name] = target.value;
  target.setCustomValidity("");
  target.removeAttribute("aria-invalid");
  const error = form.querySelector(".error");
  if (error) error.textContent = "";
});

screen.addEventListener("keydown", (event) => {
  if (event.target.id === "exercise-search" && event.key === "Enter") event.preventDefault();
});

screen.addEventListener("invalid", ({ target }) => target.setAttribute("aria-invalid", "true"), true);

screen.addEventListener("submit", (event) => {
  event.preventDefault();
  if (event.target.id === "draft-form") {
    const title = draft.title.trim();
    if (!title) {
      const name = screen.querySelector("#template-name");
      name.setCustomValidity("Enter a template name.");
      name.reportValidity();
      return;
    }
    if (!draft.exercises.length) {
      screen.querySelector(".error").textContent = "Add at least one exercise before saving.";
      return;
    }
    const saved = { id: draft.id ?? `template-${nextId++}`, title, description: draft.description.trim(), exercises: draft.exercises };
    for (const item of saved.exercises) {
      for (const set of item.sets) {
        set.reps = Number(set.reps);
        set.weight = Number(set.weight);
      }
    }
    const index = templates.findIndex((item) => item.id === saved.id);
    if (index === -1) templates.push(saved);
    else templates[index] = saved;
    draft = null;
    go(`#templates/${saved.id}`);
  } else {
    const completed = { ...activeSession, id: `session-${nextId++}`, date: new Date().toISOString() };
    for (const item of completed.exercises) {
      for (const set of item.sets) {
        set.actualReps = Number(set.actualReps);
        set.actualWeight = Number(set.actualWeight);
      }
    }
    history.unshift(completed);
    activeSession = null;
    go(`#history/${completed.id}`);
  }
});

window.addEventListener("hashchange", () => {
  const [page, id] = route();
  const inSheet = id || page === "draft" || page === "session";
  render(inSheet ? "#sheet-title" : "h1");
});
deviceTheme.addEventListener("change", applyAppearance);
applyAppearance();
render();

