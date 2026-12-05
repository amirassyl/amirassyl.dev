import { connectFactory } from "./live.js";
const office = window.OfficeScene;

const $ = (id) => document.getElementById(id);
const roster = {
  pm: "Manager",
  architect: "Architect",
  designer: "Designer",
  "eng-1": "Engineer 1",
  "eng-2": "Engineer 2",
  qa: "Inspector",
  reviewer: "Auditor",
  release: "Distributor",
};
const stages = ["Instructions", "Design", "Develop", "Review", "Launch"];
const lanes = {
  todo: "To do",
  claimed: "In progress",
  review: "In review",
  done: "Done",
  blocked: "Blocked",
};
const stageFor = {
  pm: 0,
  architect: 1,
  designer: 1,
  engineer: 2,
  qa: 3,
  reviewer: 3,
  release: 4,
};
const seen = new Set();
let live = false;
let state, tape = [], cursor = 0, timer, speed = 1;
const time = (stamp) =>
  new Date(stamp).toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
function el(tag, text, cls) {
  const item = document.createElement(tag);
  if (text !== undefined) item.textContent = text;
  if (cls) item.className = cls;
  return item;
}
function reset() {
  state = {
    run: "",
    idea: "",
    start: null,
    last: null,
    provider: null,
    usd: null,
    tokens: null,
    tasks: new Map(),
    messages: [],
    tools: [],
    failure: "",
    gates: new Map(),
    ship: null,
    failed: false,
  };
  seen.clear();
  office.reset();
  $("ask-history").replaceChildren();
  $("office-update").textContent = "";
}
function apply(event, eventId) {
  if (
    !event ||
    typeof event.run !== "string" ||
    !event.data ||
    !Number.isFinite(Date.parse(event.ts))
  )
    return;
  if (state.run && state.run !== event.run) reset();
  // SSE reconnects can deliver the same history again.
  const key =
    event.type === "handoff" && event.data.eventId
      ? event.run + "/handoff/" + event.data.eventId
      : eventId || JSON.stringify(event);
  if (seen.has(key)) return;
  seen.add(key);
  const { type, data, ts } = event;
  state.run = event.run;
  state.start ??= Date.parse(ts);
  state.last = Date.parse(ts);
  if (data.idea) state.idea = String(data.idea);
  if (data.provider === "codex" || data.provider === "claude")
    state.provider = data.provider;
  switch (type) {
    case "task":
      if (data.id && Object.hasOwn(lanes, data.status)) {
        const previous = state.tasks.get(data.id);
        state.tasks.set(data.id, data);
        if (
          data.status === "done" &&
          previous?.status !== "done" &&
          roster[data.owner]
        ) {
          const update = {
            ...event,
            agent: data.owner,
            type: "msg",
            data: { text: "Finished: " + (data.title || data.id) },
          };
          state.messages.push(update);
          return update;
        }
      }
      break;
    case "msg":
      state.messages.push(event);
      if (event.agent === "factory" && data.status === "failed") {
        state.failed = true;
        state.failure = String(
          data.text || "The factory stopped before finishing.",
        );
      }
      break;
    case "tool":
      state.tools.push(event);
      break;
    case "handoff":
      state.messages.push(event);
      break;
    case "gate":
      state.gates.set(String(data.name), data);
      break;
    case "cost":
      if (Number.isFinite(data.usd)) state.usd = (state.usd ?? 0) + data.usd;
      if (Number.isSafeInteger(data.tokens) && data.tokens >= 0)
        state.tokens = (state.tokens ?? 0) + data.tokens;
      break;
    case "ship":
      state.ship = data;
      break;
  }
  return event;
}
function active() {
  if (state.failed) return [];
  return Array.from(state.tasks.values()).filter(
    (task) => task.status === "claimed",
  );
}
function finished() {
  return (
    state.failed ||
    [...state.tasks.values()].some(
      (t) => t.id === "ship" && ["done", "blocked"].includes(t.status),
    )
  );
}
function elapsed() {
  const end = state.last;
  const sec =
    state.start === null
      ? 0
      : Math.max(0, Math.floor((end - state.start) / 1000));
  return [Math.floor(sec / 60), sec % 60]
    .map((v) => String(v).padStart(2, "0"))
    .join(":");
}
function metrics() {
  const tasks = [...state.tasks.values()];
  const gates = [...state.gates.entries()];
  const unit = gates
    .filter(([name]) => /unit|test/i.test(name) && !/holdout/i.test(name))
    .at(-1)?.[1];
  const hold = gates.filter(([name]) => /holdout/i.test(name)).at(-1)?.[1];
  const values = {
    Elapsed: elapsed(),
    ...(state.provider === "codex"
      ? {
          "ChatGPT plan":
            state.tokens === null
              ? "Subscription"
              : state.tokens.toLocaleString() + " tokens",
        }
      : {
          Spend:
            state.usd === null && state.provider !== "claude"
              ? "—"
              : "$" + (state.usd ?? 0).toFixed(2),
        }),
    "Tasks done":
      tasks.filter((t) => t.status === "done").length + " / " + tasks.length,
    Tests: unit ? unit.passed + " / " + unit.total : "—",
    Holdout: hold?.total
      ? Math.round((hold.passed / hold.total) * 100) + "%"
      : "—",
    Working: new Set(
      active()
        .map((t) => t.owner)
        .filter(Boolean),
    ).size,
  };
  $("metrics").replaceChildren(
    ...Object.entries(values).map(([label, value]) => {
      const dl = el("dl");
      dl.append(el("dt", label), el("dd", value));
      return dl;
    }),
  );
}
function stageName() {
  const stagesInProgress = [...state.tasks.values()]
    .filter((task) => ["claimed", "review"].includes(task.status))
    .map((task) =>
      task.kind === "holdout"
        ? 1
        : task.kind === "ux"
          ? 3
          : stageFor[String(task.role).toLowerCase()],
    )
    .filter(Number.isInteger);
  return stages[Math.min(...stagesInProgress)] ?? "Starting";
}
function stageOf(task) {
  return task.kind === "holdout"
    ? 1
    : task.kind === "ux"
      ? 3
      : stageFor[String(task.role).toLowerCase()];
}
function progressBar() {
  const tasks = [...state.tasks.values()];
  const index = (list) => list.map(stageOf).filter(Number.isInteger);
  const open = index(
    tasks.filter((t) => ["claimed", "review"].includes(t.status)),
  );
  const closed = index(tasks.filter((t) => t.status === "done"));
  let current = !state.run
    ? -1
    : open.length
      ? Math.min(...open)
      : closed.length
        ? Math.max(...closed) + 1
        : 0;
  if (finished() && !state.failed) current = stages.length;
  $("progress-stages").replaceChildren(
    ...stages.map((name, i) => {
      const item = el("li");
      item.append(el("span", name, "step-name"));
      if (i < current) item.className = "done";
      if (i === current) {
        item.className = state.failed ? "failed" : "current";
        item.setAttribute("aria-current", "step");
        const inStage = tasks.filter((t) => stageOf(t) === i);
        const share = inStage.length
          ? inStage.filter((t) => t.status === "done").length / inStage.length
          : 0;
        item.style.setProperty("--fill", Math.max(12, share * 100) + "%");
      }
      return item;
    }),
  );
}
// Both engineers share one desk in the office.
const stationOf = (id) => roster[id]?.replace(/ \d+$/, "");
let shownWorker = "";
function workerPanel() {
  const ids = Object.keys(roster).filter((id) => stationOf(id) === shownWorker);
  const working = active().filter((t) => ids.includes(t.owner));
  const status = $("worker-status");
  status.textContent = working.length ? "Working" : "Idle";
  status.className = "eyebrow" + (working.length ? " working" : "");
  $("worker-title").textContent = shownWorker;
  const who = (id) => (ids.length > 1 ? roster[id] + " · " : "");
  const panel = $("worker-panel");
  panel.replaceChildren(el("h3", "Now"));
  if (working.length)
    for (const task of working) {
      const now = el("div", undefined, "now");
      now.append(
        el("strong", task.title || task.id),
        el("span", who(task.owner) + lanes[task.status]),
      );
      panel.append(now);
    }
  else panel.append(el("p", "Not on a task right now.", "empty"));
  const owned = [...state.tasks.values()].filter((t) => ids.includes(t.owner));
  panel.append(el("h3", "Tasks"));
  if (owned.length) {
    const list = el("ul", undefined, "task-list");
    for (const task of owned) {
      const item = el("li");
      item.append(
        el("span", task.title || task.id),
        el("small", who(task.owner) + lanes[task.status]),
      );
      list.append(item);
    }
    panel.append(list);
  } else panel.append(el("p", "No tasks yet.", "empty"));
  const history = [...state.messages, ...state.tools]
    .filter(
      (e) =>
        ids.includes(e.agent) ||
        (e.type === "handoff" &&
          (ids.includes(e.data.from) || ids.includes(e.data.to))),
    )
    .sort((a, b) => Date.parse(b.ts) - Date.parse(a.ts))
    .slice(0, 80);
  panel.append(el("h3", "History"));
  if (!history.length) panel.append(el("p", "No activity yet.", "empty"));
  for (const e of history)
    panel.append(
      entry(
        e,
        e.type === "handoff"
          ? "Handoff"
          : e.type === "tool"
            ? (e.data.name ?? "Tool")
            : roster[e.agent],
        e.type === "handoff"
          ? handoffText(e)
          : (e.data.text ?? e.data.detail ?? ""),
      ),
    );
}
function openWorker(name) {
  shownWorker = name;
  workerPanel();
  if (!$("worker-dialog").open) {
    openDialog("worker-dialog", office.tag?.(name) ?? $("office-canvas"));
    growFrom($("worker-dialog"), office.figure?.(name));
  }
}
// Pixel-stepped grow: the panel unfolds out of the agent in chunky frames.
const calm = matchMedia("(prefers-reduced-motion: reduce)");
function growFrom(dialog, from, reverse = false) {
  if (!from || calm.matches || !dialog.animate) return null;
  const to = dialog.getBoundingClientRect();
  const sx = Math.max(0.04, from.width / to.width),
    sy = Math.max(0.04, from.height / to.height);
  const dx = from.left + from.width / 2 - (to.left + to.width / 2),
    dy = from.top + from.height / 2 - (to.top + to.height / 2);
  const start = `translate(${dx}px, ${dy}px) scale(${sx}, ${sy})`;
  const frames = [
    { transform: start, opacity: 0.4 },
    { transform: "none", opacity: 1 },
  ];
  const timing = {
    duration: reverse ? 200 : 320,
    easing: "steps(9, end)",
    fill: "both",
  };
  // Content appears once the box has opened, so text never squashes.
  const inner = [...dialog.children];
  inner.forEach((child) =>
    child.animate([{ opacity: 0 }, { opacity: 0, offset: 0.6 }, { opacity: 1 }], {
      ...timing,
      easing: "steps(3, end)",
      direction: reverse ? "reverse" : "normal",
    }),
  );
  return dialog.animate(frames, {
    ...timing,
    direction: reverse ? "reverse" : "normal",
  });
}
function handoffText(e) {
  const { from, to, title, taskId } = e.data;
  return (
    (roster[from] ?? from) +
    " passed “" +
    (title || taskId) +
    "” to " +
    (roster[to] ?? to) +
    "."
  );
}
function progressText(text) {
  const line = String(text || "")
    .replace(/@[\w-]+/g, (id) => roster[id.slice(1)] ?? id)
    .replace(/\s+/g, " ")
    .trim();
  const sentence = line.match(/^.*?[.!?](?:\s|$)/)?.[0]?.trim() ?? line;
  return sentence.length <= 100
    ? sentence
    : sentence.slice(0, 97).replace(/\s+\S*$/, "") + "…";
}
function animateEvent(e) {
  if (e.type === "handoff") {
    const { from, to, title, taskId } = e.data;
    if (matchMedia("(prefers-reduced-motion: reduce)").matches)
      $("office-update").textContent = handoffText(e);
    else if (roster[from] && roster[to])
      office.handoff(roster[from], roster[to], title || taskId);
  } else if (e.type === "msg" && roster[e.agent] && e.data.text) {
    office.bubble(roster[e.agent], progressText(e.data.text));
  }
}
function entry(e, title, text) {
  const article = el("article", undefined, "entry"),
    head = el("div");
  head.append(el("strong", title), el("time", time(e.ts)));
  article.append(head, el("p", text));
  return article;
}
function channel() {
  const list = $("messages");
  const stick = list.scrollHeight - list.scrollTop - list.clientHeight < 8;
  $("post-count").textContent = state.messages.length + " posts";
  list.replaceChildren(
    ...state.messages.map((e) =>
      e.type === "handoff"
        ? entry(e, "Handoff", handoffText(e))
        : entry(
            e,
            roster[e.agent] ?? (e.agent === "factory" ? "Factory" : e.agent),
            e.data.text,
          ),
    ),
  );
  if (!state.messages.length)
    list.append(el("p", "Agent messages will appear here.", "empty"));
  if (stick) list.scrollTop = list.scrollHeight;
}
function workerDetail() {
  const who = $("worker-select").value;
  const task = active().find((t) => t.owner === who);
  const panel = $("worker-detail");
  panel.replaceChildren(el("p", task ? task.title : "No current task."));
  for (const [title, events] of [
    ["Updates", state.messages],
    ["Tool activity", state.tools],
  ]) {
    const rows = events.filter(
      (e) => e.agent === who || (e.type === "handoff" && e.data.from === who),
    );
    panel.append(el("h3", title));
    if (!rows.length) panel.append(el("p", "No activity yet.", "empty"));
    for (const e of rows) {
      panel.append(
        entry(
          e,
          e.data.name ?? roster[who],
          e.type === "handoff"
            ? handoffText(e)
            : (e.data.text ?? e.data.detail ?? ""),
        ),
      );
    }
  }
}
function board() {
  $("board-count").textContent = state.tasks.size + " tasks";
  $("board").replaceChildren(
    ...Object.entries(lanes).map(([status, title]) => {
      const tasks = [...state.tasks.values()].filter(
        (t) => t.status === status,
      );
      const lane = el("div", undefined, "lane"),
        head = el("h3", title);
      head.append(el("span", tasks.length));
      lane.append(head);
      for (const task of tasks) {
        const card = el(
          "article",
          undefined,
          "card" + (task.kind === "bug" ? " bug" : ""),
        );
        card.append(
          el("strong", (task.kind === "bug" ? "Bug · " : "") + task.title),
          el(
            "small",
            task.owner ? (roster[task.owner] ?? task.owner) : task.role,
          ),
        );
        lane.append(card);
      }
      return lane;
    }),
  );
}
function url(value) {
  if (typeof value !== "string" || !value.trim()) return null;
  try {
    const parsed = new URL(value, location.href);
    return ["https:", "http:"].includes(parsed.protocol) ? parsed.href : null;
  } catch {
    return null;
  }
}
let renderedShip;
function release() {
  const panel = $("ship"),
    data = state.ship;
  if (data === renderedShip) return;
  renderedShip = data;
  panel.replaceChildren();
  if (!data) {
    panel.append(
      el(
        "p",
        "The preview and acceptance results appear when a build ships.",
        "empty",
      ),
    );
    return;
  }
  const href = live ? null : url(data.url),
    pr = live ? null : url(data.pr);
  for (const [name, dest] of [
    ["Open preview", href],
    ["View pull request", pr],
  ]) {
    if (!dest) continue;
    const a = el("a", name);
    a.href = dest;
    a.rel = "noopener noreferrer";
    a.target = "_blank";
    panel.append(a);
  }
  if (Array.isArray(data.criteria) && data.criteria.length) {
    const table = el("table", undefined, "trace");
    const headings = table.createTHead().insertRow();
    for (const title of ["Criterion", "Test", "Result"])
      headings.append(el("th", title));
    const body = table.createTBody();
    for (const item of data.criteria) {
      if (!item || typeof item !== "object") continue;
      const row = body.insertRow();
      for (const value of [
        item.criterion ?? item.title ?? item.id,
        item.test ?? item.id,
        item.status ??
          (item.passed === true
            ? "Passed"
            : item.passed === false
              ? "Failed"
              : "Pending"),
      ])
        row.append(el("td", value ?? "—"));
    }
    panel.append(table);
  }
}
function failureReason() {
  if (!state.failed) return "";
  if (
    /browser.*(?:failed to launch|could not (?:start|launch)|launch.*fail)|browserType\.launch|executable doesn't exist|failed to launch.*browser/i.test(
      state.failure,
    )
  )
    return "The test browser could not start. The browser checks did not run, so their outcome is unknown.";
  return state.failure.replace(/^Error:\s*/, "");
}
function answer(raw) {
  if (!state.run) return "There are no updates for this run yet.";
  const question = raw.toLowerCase();
  const workers = active().map(
    (t) => (roster[t.owner] ?? t.owner) + " is working on “" + t.title + "”.",
  );
  const latest = state.messages.at(-1);
  const lastPost =
    latest &&
    (latest.type === "handoff"
      ? handoffText(latest)
      : String(latest.data.text || ""));
  if (/why|stop|error|fail|wrong|stuck/.test(question) && state.failed)
    return failureReason();
  if (
    /handoff|hand.?off|pass(?:ed|ing)? (?:it|the (?:work|task|folder))|deliver|transfer/.test(
      question,
    )
  ) {
    const transfer = state.messages.findLast((e) => e.type === "handoff");
    return transfer
      ? handoffText(transfer)
      : "This run has no recorded handoffs yet.";
  }
  if (/check|test|pass|verify/.test(question)) {
    const results = [...state.gates.values()]
      .filter((g) => Number.isFinite(g.total))
      .map((g) => g.name + ": " + g.passed + " of " + g.total + " passed.");
    return (
      [state.failed ? failureReason() : "", ...results]
        .filter(Boolean)
        .join(" ") ||
      "The factory has not reported test results for this run yet."
    );
  }
  if (/who|working|busy/.test(question))
    return (
      workers.join(" ") ||
      (finished()
        ? "No one is working on this run now."
        : "No worker has a claimed task right now.")
    );
  if (/brief|building|request|idea/.test(question) && state.idea)
    return "The brief is “" + state.idea + "”.";
  if (/status|stage|progress|happen|update|stop|why|done|latest/.test(question))
    return state.failed
      ? failureReason()
      : finished()
        ? "This run finished. The release details are available in the run record."
        : workers.join(" ") ||
          lastPost ||
          "The factory is waiting for its next update.";
  const role = Object.entries(roster).find(([, name]) =>
    question.includes(name.toLowerCase()),
  );
  if (role) {
    const task = active().find((t) => t.owner === role[0]);
    if (task) return role[1] + " is working on “" + task.title + "”.";
    const post = state.messages.findLast(
      (e) => e.agent === role[0] && e.type === "msg",
    );
    return post
      ? role[1] + " last reported: " + post.data.text
      : role[1] + " has no current task or recorded update.";
  }
  return "I can answer from this run’s record. Ask who is working, what the last handoff was, or whether the checks ran.";
}
function render() {
  $("idea").textContent =
    state.idea || (state.run ? "Factory run" : "Waiting for a run");
  $("run-id").textContent = state.run + (state.failed ? " · Run failed" : "");
  metrics();
  progressBar();
  if ($("worker-dialog").open) workerPanel();
  office.setWorkers(
    active()
      .map((t) => roster[t.owner])
      .filter(Boolean),
  );
  if ($("channel-dialog").open) channel();
  board();
  if ($("worker-select").closest("details").open) workerDetail();
  release();
}
function pause() {
  clearTimeout(timer);
  timer = undefined;
  $("play").textContent =
    cursor === tape.length && tape.length ? "Restart" : "Play";
}
function progress() {
  $("seek").max = tape.length;
  $("seek").value = cursor;
  $("position").textContent = cursor + " / " + tape.length;
}
function seek(index) {
  pause();
  reset();
  cursor = index;
  tape
    .slice(0, index)
    .forEach((event, position) => apply(event, "replay-" + position));
  render();
  progress();
  pause();
}
function step() {
  if (cursor >= tape.length) {
    pause();
    return;
  }
  const event = tape[cursor++];
  const update = apply(event, "replay-" + (cursor - 1));
  render();
  if (update) animateEvent(update);
  progress();
  if (cursor === tape.length) {
    pause();
    return;
  }
  const gap = Date.parse(tape[cursor].ts) - Date.parse(event.ts);
  timer = setTimeout(step, Math.min(1200, Math.max(100, gap)) / speed);
}
function play() {
  if (timer) {
    pause();
    return;
  }
  if (!tape.length) return;
  if (cursor === tape.length) seek(0);
  $("play").textContent = "Pause";
  step();
}
$("play").onclick = play;
$("seek").oninput = (e) => seek(Number(e.target.value));
$("speed").onclick = () => {
  speed = speed === 4 ? 1 : speed * 2;
  $("speed").textContent = speed + "×";
};
function openDialog(id, launcher) {
  const dialog = $(id);
  dialog.showModal();
  dialog.addEventListener("close", () => launcher.focus(), { once: true });
}
$("channel-open").onclick = () => {
  openDialog("channel-dialog", $("channel-open"));
  channel();
};
$("ask-open").onclick = () => {
  openDialog("ask-dialog", $("ask-open"));
  $("ask-input").focus();
};
$("ask-form").onsubmit = (e) => {
  e.preventDefault();
  const question = $("ask-input").value.trim();
  if (!question) return;
  const history = $("ask-history");
  history.append(
    entry({ ts: Date.now() }, "You", question),
    entry({ ts: Date.now() }, "Scramble", answer(question)),
  );
  history.scrollTop = history.scrollHeight;
  $("ask-input").value = "";
};
document
  .querySelectorAll("dialog .close")
  .forEach((btn) => (btn.onclick = () => closeDialog(btn.closest("dialog"))));
// The worker panel folds back into its agent; other dialogs close at once.
function closeDialog(dialog) {
  const anim =
    dialog.id === "worker-dialog"
      ? growFrom(dialog, office.figure?.(shownWorker), true)
      : null;
  if (!anim) return dialog.close();
  anim.onfinish = () => {
    dialog.close();
    dialog.getAnimations({ subtree: true }).forEach((a) => a.cancel());
  };
}
$("worker-dialog").addEventListener("cancel", (e) => {
  e.preventDefault();
  closeDialog($("worker-dialog"));
});
$("worker-select").replaceChildren(
  ...Object.entries(roster).map(([id, label]) => new Option(label, id)),
);
$("worker-select").onchange = workerDetail;
$("worker-select")
  .closest("details")
  .addEventListener("toggle", () => {
    if ($("worker-select").closest("details").open) workerDetail();
  });
$("office-canvas").addEventListener("worker-select", (e) => openWorker(e.detail.name));
office.mount($("office-canvas"));
const replays = new Map();
let applied = 0;
connectFactory({
  async loadReplay(mode, stillSelected) {
    live = false;
    pause();
    reset();
    render();
    $("connection").textContent = "Loading replay";
    if (!replays.has(mode)) {
      const response = await fetch(mode === "notes" ? "./notes-replay.json" : "./replay.json");
      if (!response.ok) throw Error("Replay unavailable");
      replays.set(mode, await response.json());
    }
    if (!stillSelected()) return;
    tape = replays.get(mode);
    $("connection").textContent = "Recorded run";
    $("playback").hidden = false;
    seek(1);
    if (!calm.matches) play();
  },
  beginLive(run) {
    live = true;
    pause();
    $("playback").hidden = true;
    reset();
    applied = 0;
    state.run = run.id;
    state.idea = run.idea || "";
    render();
  },
  updateLive(snapshot) {
    const events = Array.isArray(snapshot.events) ? snapshot.events : [];
    for (let i = applied; i < events.length; i++) {
      const event = apply(events[i], "live-" + i);
      if (applied > 0 && event) animateEvent(event);
    }
    applied = events.length;
    if (snapshot.status === "failed") {
      state.failed = true;
      state.failure ||= snapshot.error || "This run stopped before release.";
    }
    render();
  },
});
