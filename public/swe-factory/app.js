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
const stages = ["Spec", "Design", "Build", "QA", "Review", "Ship"];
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
  reviewer: 4,
  release: 5,
};
const seen = new Set();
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
          ? 4
          : stageFor[String(task.role).toLowerCase()],
    )
    .filter(Number.isInteger);
  return stages[Math.min(...stagesInProgress)] ?? "Starting";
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
  const href = url(data.url),
    pr = url(data.pr);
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
  if (href) {
    const frame = el("iframe");
    frame.title = "Shipped app preview";
    const localPreview = /^\/preview\/[a-zA-Z0-9_-]+\/$/.test(data.url);
    frame.setAttribute(
      "sandbox",
      localPreview
        ? "allow-scripts allow-forms allow-same-origin"
        : "allow-scripts",
    );
    frame.referrerPolicy = "no-referrer";
    frame.src = href;
    panel.append(frame);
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
  .forEach((btn) => (btn.onclick = () => btn.closest("dialog").close()));
$("worker-select").replaceChildren(
  ...Object.entries(roster).map(([id, label]) => new Option(label, id)),
);
$("worker-select").onchange = workerDetail;
$("worker-select")
  .closest("details")
  .addEventListener("toggle", () => {
    if ($("worker-select").closest("details").open) workerDetail();
  });
office.mount($("office-canvas"));
try {
  const response = await fetch("./replay.json");
  if (!response.ok) throw new Error("Replay unavailable");
  tape = await response.json();
  $("connection").textContent = "Recorded run";
  $("playback").hidden = false;
  seek(1);
  if (!matchMedia("(prefers-reduced-motion: reduce)").matches) play();
} catch {
  $("connection").textContent = "Replay unavailable";
}
