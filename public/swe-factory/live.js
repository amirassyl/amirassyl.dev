const byId = (id) => document.getElementById(id);
const endpoint = "/api/factory/runs";
const storageKey = "scramble-active-run";
const statusLabels = {
  queued: "Queued",
  running: "Live run",
  done: "Run complete",
  failed: "Run failed",
};
const terminal = (status) => status === "done" || status === "failed";
function recover() {
  try {
    const saved = JSON.parse(sessionStorage.getItem(storageKey));
    if (typeof saved?.id === "string" && typeof saved.token === "string") return saved;
  } catch { /* Storage may be disabled in a private browser. */ }
  return null;
}
function remember(run) {
  try {
    if (run) sessionStorage.setItem(storageKey, JSON.stringify(run));
    else sessionStorage.removeItem(storageKey);
  } catch { /* The current page can still track its run. */ }
}
async function request(path, { body, token, requestKey } = {}) {
  const headers = new Headers();
  if (requestKey) headers.set("Idempotency-Key", requestKey);
  if (token) headers.set("Authorization", "Bearer " + token);
  if (body) headers.set("Content-Type", "application/json");
  let response;
  try {
    response = await fetch(path, {
      method: body ? "POST" : "GET", headers,
      body: body ? JSON.stringify(body) : undefined,
      cache: "no-store", credentials: "omit", redirect: "error",
      signal: AbortSignal.timeout(20000),
    });
  } catch {
    throw Error("Could not reach the factory. Check your connection.");
  }
  if (response.status === 204) return;
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    const fallback = ({
      409: "The factory is busy. Try again shortly.",
      429: "The factory has reached its run limit. Try again later.",
      503: "The factory is temporarily unavailable. Try again shortly.",
    })[response.status] || "The factory could not complete this request.";
    const err = Error(typeof data?.error === "string" ? data.error : fallback);
    err.status = response.status;
    throw err;
  }
  return data;
}

export function connectFactory({ loadReplay, beginLive, updateLive }) {
  let run = recover();
  let generation = 0, timer, status, review;
  let starting = false, deciding = false, attempt;
  const source = byId("source");
  const liveOption = source.querySelector('[value="live"]');
  const launcher = byId("new-run");
  const editor = byId("run-dialog");
  const runPath = () => endpoint + "/" + encodeURIComponent(run.id);
  function actionLabel() {
    const pending = source.value === "live" && review?.status === "pending";
    const ongoing = run && !terminal(status);
    const label = pending ? "Review spec" : ongoing ? "View current run" : "I want to build a new project";
    if (launcher.textContent !== label) launcher.textContent = label;
    if (ongoing) launcher.removeAttribute("aria-haspopup");
    else launcher.setAttribute("aria-haspopup", "dialog");
  }
  function editSpec(editing) {
    byId("spec-actions").hidden = editing;
    byId("spec-changes").hidden = !editing;
    byId("spec-revise").setAttribute("aria-expanded", String(editing));
  }
  function showReview(draft) {
    byId("spec-review").hidden = !draft;
    if (!draft) { review = undefined; return; }
    const changed = draft.revision !== review?.revision;
    review = draft;
    if (changed) {
      byId("spec-version").textContent = "Draft " + draft.revision;
      for (const [id, values] of [["spec-behaviors", draft.behaviors], ["spec-assumptions", draft.assumptions]]) {
        byId(id).replaceChildren(...(values || []).map(text => {
          const item = document.createElement("li");
          item.textContent = text;
          return item;
        }));
      }
      byId("spec-no-assumptions").hidden = Boolean(draft.assumptions?.length);
      byId("spec-error").textContent = "";
      byId("spec-feedback").value = "";
      editSpec(false);
    }
    byId("spec-draft").hidden = draft.status !== "pending";
    byId("spec-status").textContent = ({
      pending: "Review the spec to continue the build.",
      approve: "Spec approved.",
      revise: "Revision requested. The manager is updating the spec.",
    })[draft.status] || "";
  }
  async function poll(version) {
    try {
      const snapshot = await request(runPath(), {token:run.token});
      if (version !== generation) return;
      status = snapshot.status;
      updateLive(snapshot);
      byId("download-project").hidden = snapshot.download !== true;
      showReview(terminal(status) ? null : snapshot.review);
      byId("connection").textContent = statusLabels[status] || "Live run";
      byId("run-reason").textContent = snapshot.error || "";
      actionLabel();
      if (terminal(status)) return;
    } catch (err) {
      if (version !== generation) return;
      if ([401, 403, 404, 410].includes(err.status)) {
        remember(null);
        run = null;
        liveOption.disabled = true;
        showReview(null);
        actionLabel();
        byId("connection").textContent = "Run unavailable";
        byId("run-reason").textContent = "This run is no longer available. Start a new project.";
        return;
      }
      byId("connection").textContent = "Reconnecting";
      byId("run-reason").textContent = err.message + " Retrying…";
    }
    timer = setTimeout(() => poll(version), 2500);
  }
  function select(mode) {
    clearTimeout(timer);
    const version = ++generation;
    source.value = mode;
    byId("download-project").hidden = true;
    byId("download-error").hidden = true;
    byId("run-reason").textContent = "";
    showReview(null);
    actionLabel();
    if (mode === "live" && run) {
      byId("connection").textContent = "Loading run";
      beginLive(run);
      poll(version);
    } else {
      loadReplay(mode, () => version === generation).catch(() => {
        if (version === generation) byId("connection").textContent = "Replay unavailable";
      });
    }
  }
  byId("download-project").onclick = async () => {
    if (!run || source.value !== "live") return;
    const version = generation;
    const button = byId("download-project");
    const error = byId("download-error");
    button.disabled = true;
    error.hidden = true;
    try {
      const response = await fetch(runPath() + "/download", {
        headers: { Authorization: "Bearer " + run.token },
        cache: "no-store", credentials: "omit", redirect: "error",
        signal: AbortSignal.timeout(30000),
      });
      if (!response.ok) throw Error();
      const blob = await response.blob();
      if (version !== generation) return;
      const link = document.createElement("a");
      const objectUrl = URL.createObjectURL(new Blob([blob], { type: "application/zip" }));
      link.href = objectUrl;
      link.download = "factory-project.zip";
      link.click();
      setTimeout(() => URL.revokeObjectURL(objectUrl), 30000);
    } catch {
      if (version === generation) {
        error.textContent = "Could not download the project. Try again.";
        error.hidden = false;
      }
    } finally { button.disabled = false; }
  };
  source.onchange = () => select(source.value);
  launcher.onclick = () => {
    if (run && !terminal(status)) {
      if (source.value !== "live") return select("live");
      const target = byId(review?.status === "pending" ? "spec-approve" : "connection");
      target.scrollIntoView({block:"center"});
      target.focus({preventScroll:true});
      return;
    }
    byId("run-error").textContent = "";
    editor.showModal();
    byId("run-idea").focus();
  };
  editor.addEventListener("close", () => launcher.focus());
  byId("run-form").onsubmit = async event => {
    event.preventDefault();
    if (starting) return;
    const idea = byId("run-idea").value.trim();
    if (!idea) {
      byId("run-error").textContent = "Enter an idea to start your run.";
      byId("run-idea").focus();
      return;
    }
    starting = true;
    byId("submit-run").disabled = true;
    byId("run-error").textContent = "Starting…";
    try {
      if (attempt?.idea !== idea) {
        attempt = { idea, key: crypto.randomUUID() + crypto.randomUUID() };
      }
      const result = await request(endpoint, { body: { idea }, requestKey: attempt.key });
      if (typeof result?.id !== "string" || typeof result.token !== "string") throw Error("The factory returned an incomplete run record.");
      run = {id:result.id, token:result.token, idea};
      attempt = undefined;
      remember(run);
      liveOption.disabled = false;
      status = "queued";
      byId("run-idea").value = "";
      editor.close();
      select("live");
    } catch (err) {
      byId("run-error").textContent = err.message;
    } finally {
      starting = false;
      byId("submit-run").disabled = false;
    }
  };
  async function decide(action, feedback) {
    if (!run || deciding || review?.status !== "pending") return;
    const version = generation;
    deciding = true;
    for (const btn of byId("spec-draft").querySelectorAll("button")) btn.disabled = true;
    byId("spec-error").textContent = "";
    try {
      await request(runPath()+"/review", {token:run.token, body:{revision:review.revision, action, feedback}});
      if (version === generation) showReview({...review,status:action});
    } catch (err) {
      if (version === generation) byId("spec-error").textContent = err.message;
    } finally {
      deciding = false;
      for (const btn of byId("spec-draft").querySelectorAll("button")) btn.disabled = false;
      if (version === generation) {
        clearTimeout(timer);
        poll(++generation);
      }
    }
  }
  byId("spec-approve").onclick = () => decide("approve");
  byId("spec-revise").onclick = () => { editSpec(true); byId("spec-feedback").focus(); };
  byId("spec-cancel").onclick = () => { editSpec(false); byId("spec-revise").focus(); };
  byId("spec-changes").onsubmit = event => {
    event.preventDefault();
    const field = byId("spec-feedback");
    if (field.value.trim()) decide("revise", field.value.trim());
    else { byId("spec-error").textContent = "Describe the change you want."; field.focus(); }
  };
  liveOption.disabled = !run;
  const requestedReplay = new URLSearchParams(location.search).get("replay");
  select(requestedReplay === "notes" ? "notes" : run ? "live" : "replay");
}
