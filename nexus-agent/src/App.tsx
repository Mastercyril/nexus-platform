import { useEffect, useState, type FormEvent } from "react";

type Kind = "once" | "interval" | "hourly" | "daily" | "weekly" | "monthly" | "cron";
type CatalogItem = {
  id: string;
  name: string;
  keyLabel: string;
  extraLabel: string;
  hint: string;
  signIn: string;
};
type ConnectorView = { id: string; name: string; keySet: boolean; extra: string };
type Agent = {
  id: string;
  name: string;
  instructions: string;
  connectorIds: string[];
  connectors: ConnectorView[];
};
type Schedule = {
  kind: Kind;
  hour: number;
  minute: number;
  weekday: number;
  cron: string;
  onceAt: string | null;
  every?: number;
  unit?: string;
  monthDay?: number;
  weekdays?: number[];
};
type Task = {
  id: string;
  agentId: string | null;
  name: string;
  prompt: string;
  enabled: boolean;
  schedule: Schedule;
  connectorIds: string[];
  connectors: ConnectorView[];
  nextRunAt: string | null;
  lastRunAt: string | null;
};
type Run = {
  id: string;
  taskId: string;
  startedAt: string;
  finishedAt: string;
  status: "ok" | "error";
  output: string;
  engine: string;
  model: string;
};

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    ...init,
    headers: { "content-type": "application/json", ...(init?.headers || {}) },
    credentials: "same-origin",
  });
  const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
  if (!res.ok || data.ok === false) throw new Error(data.error || `Request failed (${res.status})`);
  return data as T;
}

function stamp(iso: string | null): string {
  if (!iso) return "Not scheduled";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "Not scheduled";
  return `${date.toISOString().slice(0, 16).replace("T", " ")} UTC`;
}

function pad(value: number): string {
  return String(value).padStart(2, "0");
}

function describe(task: Task): string {
  const schedule = task.schedule;
  if (schedule.kind === "interval") return `Every ${schedule.every || 1} ${schedule.unit || "hours"}`;
  if (schedule.kind === "monthly") return `Monthly day ${schedule.monthDay || 1}`;
  if (schedule.kind === "hourly") return "Hourly";
  if (schedule.kind === "daily") return `Daily ${pad(schedule.hour)}:${pad(schedule.minute)} UTC`;
  if (schedule.kind === "weekly") return `${DAYS[schedule.weekday]} ${pad(schedule.hour)}:${pad(schedule.minute)} UTC`;
  if (schedule.kind === "cron") return `Cron ${schedule.cron}`;
  return schedule.onceAt ? `Once ${stamp(schedule.onceAt)}` : "Once";
}

function ConnectorFields({
  catalog,
  selected,
  saved,
  extras,
  secrets,
  onToggle,
  onExtra,
  onSecret,
  onClear,
}: {
  catalog: CatalogItem[];
  selected: string[];
  saved: ConnectorView[];
  extras: Record<string, string>;
  secrets: Record<string, string>;
  onToggle: (id: string) => void;
  onExtra: (id: string, value: string) => void;
  onSecret: (id: string, value: string) => void;
  onClear: (id: string) => void;
}) {
  return (
    <div className="stack">
      {catalog.map((item) => {
        const on = selected.includes(item.id);
        const known = saved.find((entry) => entry.id === item.id);
        return (
          <div key={item.id}>
            <label className="check">
              <input type="checkbox" checked={on} onChange={() => onToggle(item.id)} />
              <span>
                {item.name}
                <small className="meta">{item.hint}</small>
              </span>
            </label>
            {on && (
              <div className="stack" style={{ margin: "8px 0 8px 24px" }}>
                {item.extraLabel ? (
                  <label>
                    {item.extraLabel}
                    <input value={extras[item.id] || ""} onChange={(event) => onExtra(item.id, event.target.value)} />
                  </label>
                ) : null}
                <label>
                  {item.keyLabel}
                  <input
                    type="password"
                    autoComplete="off"
                    value={secrets[item.id] || ""}
                    placeholder={known?.keySet ? "Saved. Type to replace." : "Optional"}
                    onChange={(event) => onSecret(item.id, event.target.value)}
                  />
                </label>
                {known?.keySet ? (
                  <button type="button" className="ghost" onClick={() => onClear(item.id)}>
                    Clear saved key
                  </button>
                ) : null}
                <a className="hint" href={item.signIn} target="_blank" rel="noreferrer">
                  Where to get this
                </a>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

export function App() {
  const [userId, setUserId] = useState("");
  const [catalog, setCatalog] = useState<CatalogItem[]>([]);
  const [agents, setAgents] = useState<Agent[]>([]);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [runs, setRuns] = useState<Run[]>([]);
  const [agentId, setAgentId] = useState<string | null>(null);
  const [taskId, setTaskId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  const [agentName, setAgentName] = useState("");
  const [instructions, setInstructions] = useState("");
  const [agentConnectors, setAgentConnectors] = useState<string[]>([]);
  const [agentExtras, setAgentExtras] = useState<Record<string, string>>({});
  const [agentSecrets, setAgentSecrets] = useState<Record<string, string>>({});

  const [taskName, setTaskName] = useState("");
  const [prompt, setPrompt] = useState("");
  const [taskAgent, setTaskAgent] = useState("");
  const [kind, setKind] = useState<Kind>("daily");
  const [hour, setHour] = useState(14);
  const [minute, setMinute] = useState(0);
  const [weekday, setWeekday] = useState(1);
  const [cron, setCron] = useState("0 14 * * 1");
  const [onceAt, setOnceAt] = useState("");
  const [everyN, setEveryN] = useState(2);
  const [everyUnit, setEveryUnit] = useState<"hours" | "minutes">("hours");
  const [monthDay, setMonthDay] = useState(1);
  const [weekdays, setWeekdays] = useState<number[]>([1]);
  const [taskConnectors, setTaskConnectors] = useState<string[]>([]);
  const [taskExtras, setTaskExtras] = useState<Record<string, string>>({});
  const [taskSecrets, setTaskSecrets] = useState<Record<string, string>>({});

  const selectedAgent = agents.find((agent) => agent.id === agentId) || null;
  const selectedTask = tasks.find((task) => task.id === taskId) || null;

  async function reload() {
    const [agentBody, taskBody] = await Promise.all([
      api<{ agents: Agent[] }>("/api/agents"),
      api<{ tasks: Task[] }>("/api/tasks"),
    ]);
    setAgents(agentBody.agents);
    setTasks(taskBody.tasks);
    return taskBody.tasks;
  }

  useEffect(() => {
    let cancel = false;
    (async () => {
      try {
        const session = await api<{ userId: string; connectors: CatalogItem[] }>("/api/session", {
          method: "POST",
          body: "{}",
        });
        if (cancel) return;
        setUserId(session.userId);
        setCatalog(session.connectors);
        await reload();
      } catch (err) {
        if (!cancel) setError(err instanceof Error ? err.message : "Could not open this desk");
      } finally {
        if (!cancel) setLoading(false);
      }
    })();
    return () => {
      cancel = true;
    };
  }, []);

  useEffect(() => {
    if (!taskId) {
      setRuns([]);
      return;
    }
    let cancel = false;
    api<{ runs: Run[] }>(`/api/tasks?op=history&id=${encodeURIComponent(taskId)}`)
      .then((body) => {
        if (!cancel) setRuns(body.runs);
      })
      .catch((err) => {
        if (!cancel) setError(err instanceof Error ? err.message : "Could not load runs");
      });
    return () => {
      cancel = true;
    };
  }, [taskId, tasks]);

  function fillAgent(agent: Agent | null) {
    setAgentId(agent?.id || null);
    setAgentName(agent?.name || "");
    setInstructions(agent?.instructions || "");
    setAgentConnectors(agent?.connectorIds || []);
    setAgentExtras(Object.fromEntries((agent?.connectors || []).map((item) => [item.id, item.extra])));
    setAgentSecrets({});
  }

  function fillTask(task: Task | null) {
    setTaskId(task?.id || null);
    setTaskName(task?.name || "");
    setPrompt(task?.prompt || "");
    setTaskAgent(task?.agentId || "");
    setKind(task?.schedule.kind || "daily");
    setHour(task?.schedule.hour ?? 14);
    setMinute(task?.schedule.minute ?? 0);
    setWeekday(task?.schedule.weekday ?? 1);
    setCron(task?.schedule.cron || "0 14 * * 1");
    setOnceAt(task?.schedule.onceAt ? task.schedule.onceAt.slice(0, 16) : "");
    setEveryN(task?.schedule.every || 2);
    setEveryUnit(task?.schedule.unit === "minutes" ? "minutes" : "hours");
    setMonthDay(task?.schedule.monthDay || 1);
    setWeekdays(task?.schedule.weekdays?.length ? task.schedule.weekdays : [task?.schedule.weekday ?? 1]);
    setTaskConnectors(task?.connectorIds || []);
    setTaskExtras(Object.fromEntries((task?.connectors || []).map((item) => [item.id, item.extra])));
    setTaskSecrets({});
  }

  function toggle(list: string[], id: string, setList: (ids: string[]) => void) {
    setList(list.includes(id) ? list.filter((item) => item !== id) : [...list, id]);
  }

  function schedulePayload() {
    return {
      schedule: {
        kind,
        hour,
        minute,
        weekday,
        cron,
        onceAt: kind === "once" && onceAt ? `${onceAt}:00.000Z` : null,
        every: everyN,
        unit: everyUnit,
        monthDay,
        weekdays: kind === "weekly" ? weekdays : [],
      },
    };
  }

  async function saveAgent(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const body = {
        id: agentId,
        name: agentName,
        instructions,
        connectorIds: agentConnectors,
        extras: agentExtras,
        secrets: agentSecrets,
      };
      if (agentId) await api("/api/agents?op=update", { method: "POST", body: JSON.stringify(body) });
      else await api("/api/agents", { method: "POST", body: JSON.stringify(body) });
      await reload();
      if (!agentId) fillAgent(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save the agent");
    } finally {
      setBusy(false);
    }
  }

  async function saveTask(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const body = {
        id: taskId,
        name: taskName,
        prompt,
        agentId: taskAgent || null,
        connectorIds: taskConnectors,
        extras: taskExtras,
        secrets: taskSecrets,
        ...schedulePayload(),
      };
      const saved = taskId
        ? await api<{ task: Task }>("/api/tasks?op=update", { method: "POST", body: JSON.stringify(body) })
        : await api<{ task: Task }>("/api/tasks", { method: "POST", body: JSON.stringify(body) });
      await reload();
      fillTask(saved.task);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save the task");
    } finally {
      setBusy(false);
    }
  }

  async function runNow() {
    if (!taskId) return;
    setBusy(true);
    setError("");
    try {
      await api(`/api/tasks?op=run`, { method: "POST", body: JSON.stringify({ id: taskId }) });
      await reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Run failed");
    } finally {
      setBusy(false);
    }
  }

  async function remove(kindName: "agents" | "tasks", id: string) {
    if (!confirm("Remove this from the desk?")) return;
    setBusy(true);
    setError("");
    try {
      await api(`/api/${kindName}?op=delete`, { method: "POST", body: JSON.stringify({ id }) });
      if (kindName === "agents") fillAgent(null);
      else fillTask(null);
      await reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not remove it");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="desk">
      <header className="mast">
        <div>
          <p className="kicker">13th Chamber</p>
          <h1>Nexus Agent</h1>
          <p className="lede">Joseph’s desk for scheduled QAI2 agents. This browser session keeps its own agents, tasks, and runs.</p>
        </div>
        <p className="session">
          Session
          <br />
          <strong>{userId ? userId.slice(0, 8) : loading ? "…" : "offline"}</strong>
        </p>
      </header>
      {error ? (
        <p className="banner" role="alert">
          {error}
        </p>
      ) : null}
      <div className="layout">
        <section className="panel">
          <div className="split">
            <h2>Agents</h2>
            <button type="button" className="ghost" onClick={() => fillAgent(null)}>
              New
            </button>
          </div>
          <form className="stack" onSubmit={saveAgent}>
            <label>
              Name
              <input value={agentName} onChange={(event) => setAgentName(event.target.value)} required maxLength={80} />
            </label>
            <label>
              Instructions
              <textarea value={instructions} onChange={(event) => setInstructions(event.target.value)} maxLength={8000} />
            </label>
            <ConnectorFields
              catalog={catalog}
              selected={agentConnectors}
              saved={selectedAgent?.connectors || []}
              extras={agentExtras}
              secrets={agentSecrets}
              onToggle={(id) => toggle(agentConnectors, id, setAgentConnectors)}
              onExtra={(id, value) => setAgentExtras((current) => ({ ...current, [id]: value }))}
              onSecret={(id, value) => setAgentSecrets((current) => ({ ...current, [id]: value }))}
              onClear={(id) => setAgentSecrets((current) => ({ ...current, [id]: "" }))}
            />
            <div className="row">
              <button className="primary" disabled={busy}>
                {agentId ? "Update agent" : "Create agent"}
              </button>
              {agentId ? (
                <button type="button" className="danger" disabled={busy} onClick={() => void remove("agents", agentId)}>
                  Delete
                </button>
              ) : null}
            </div>
          </form>
          <div className="list">
            {agents.length === 0 ? <p className="hint">No agents on this desk yet.</p> : null}
            {agents.map((agent) => (
              <button key={agent.id} type="button" className={agent.id === agentId ? "item on" : "item"} onClick={() => fillAgent(agent)}>
                {agent.name}
                <small>{agent.connectorIds.length ? agent.connectorIds.join(", ") : "No connectors"}</small>
              </button>
            ))}
          </div>
        </section>

        <section className="panel">
          <div className="split">
            <h2>Tasks</h2>
            <button type="button" className="ghost" onClick={() => fillTask(null)}>
              New
            </button>
          </div>
          <form className="stack" onSubmit={saveTask}>
            <label>
              Name
              <input value={taskName} onChange={(event) => setTaskName(event.target.value)} required maxLength={80} />
            </label>
            <label>
              Prompt
              <textarea value={prompt} onChange={(event) => setPrompt(event.target.value)} required maxLength={8000} />
            </label>
            <label>
              Agent
              <select value={taskAgent} onChange={(event) => setTaskAgent(event.target.value)}>
                <option value="">None</option>
                {agents.map((agent) => (
                  <option key={agent.id} value={agent.id}>
                    {agent.name}
                  </option>
                ))}
              </select>
            </label>
            <div className="row">
              <label>
                Schedule
                <select value={kind} onChange={(event) => setKind(event.target.value as Kind)}>
                  <option value="once">Once at a time</option>
                  <option value="interval">Every N minutes or hours</option>
                  <option value="hourly">Hourly</option>
                  <option value="daily">Daily at a time</option>
                  <option value="weekly">Weekly</option>
                  <option value="monthly">Monthly</option>
                  <option value="cron">Custom cron</option>
                </select>
              </label>
              {kind === "interval" ? (
                <>
                  <label>
                    Every
                    <input type="number" min={1} max={1440} value={everyN} onChange={(event) => setEveryN(Number(event.target.value) || 1)} />
                  </label>
                  <label>
                    Unit
                    <select value={everyUnit} onChange={(event) => setEveryUnit(event.target.value === "minutes" ? "minutes" : "hours")}>
                      <option value="minutes">minutes</option>
                      <option value="hours">hours</option>
                    </select>
                  </label>
                </>
              ) : null}
              {kind === "monthly" ? (
                <label>
                  Day of month
                  <input type="number" min={1} max={28} value={monthDay} onChange={(event) => setMonthDay(Number(event.target.value) || 1)} />
                </label>
              ) : null}
              {kind === "weekly" ? (
                <fieldset className="stack">
                  <legend>Days</legend>
                  {DAYS.map((day, index) => (
                    <label key={day}>
                      <input
                        type="checkbox"
                        checked={weekdays.includes(index)}
                        onChange={() =>
                          setWeekdays((current) =>
                            current.includes(index) ? current.filter((n) => n !== index) : [...current, index].sort(),
                          )
                        }
                      />
                      {day}
                    </label>
                  ))}
                </fieldset>
              ) : null}
              {kind === "daily" || kind === "weekly" ? (
                <>
                  <label>
                    Hour UTC
                    <input type="number" min={0} max={23} value={hour} onChange={(event) => setHour(Number(event.target.value))} />
                  </label>
                  <label>
                    Minute
                    <input type="number" min={0} max={59} value={minute} onChange={(event) => setMinute(Number(event.target.value))} />
                  </label>
                </>
              ) : null}
            </div>
            {kind === "cron" ? (
              <label>
                Cron, five fields, UTC
                <input value={cron} onChange={(event) => setCron(event.target.value)} placeholder="0 14 * * 1" />
              </label>
            ) : null}
            {kind === "once" ? (
              <label>
                Run at UTC
                <input type="datetime-local" value={onceAt} onChange={(event) => setOnceAt(event.target.value)} />
              </label>
            ) : null}
            <ConnectorFields
              catalog={catalog}
              selected={taskConnectors}
              saved={selectedTask?.connectors || []}
              extras={taskExtras}
              secrets={taskSecrets}
              onToggle={(id) => toggle(taskConnectors, id, setTaskConnectors)}
              onExtra={(id, value) => setTaskExtras((current) => ({ ...current, [id]: value }))}
              onSecret={(id, value) => setTaskSecrets((current) => ({ ...current, [id]: value }))}
              onClear={(id) => setTaskSecrets((current) => ({ ...current, [id]: "" }))}
            />
            <div className="row">
              <button className="primary" disabled={busy}>
                {taskId ? "Update task" : "Create task"}
              </button>
              <button type="button" className="ghost" disabled={busy || !taskId} onClick={() => void runNow()}>
                Run now
              </button>
              {taskId ? (
                <button type="button" className="danger" disabled={busy} onClick={() => void remove("tasks", taskId)}>
                  Delete
                </button>
              ) : null}
            </div>
          </form>
          <div className="list">
            {tasks.length === 0 ? <p className="hint">No tasks yet. A one-shot with no time runs on the next check.</p> : null}
            {tasks.map((task) => (
              <button key={task.id} type="button" className={task.id === taskId ? "item on" : "item"} onClick={() => fillTask(task)}>
                {task.name}
                <small>
                  {describe(task)} · next {stamp(task.nextRunAt)}
                </small>
              </button>
            ))}
          </div>
          {selectedTask ? (
            <div className="stack" style={{ marginTop: 16 }}>
              <h2>Runs</h2>
              {runs.length === 0 ? <p className="hint">No runs yet.</p> : null}
              {runs.map((run) => (
                <article key={run.id}>
                  <p className="meta">
                    <span className={run.status === "ok" ? "ok" : "bad"}>{run.status}</span> · {run.engine} · {run.model} · {stamp(run.finishedAt)}
                  </p>
                  <pre className="output">{run.output}</pre>
                </article>
              ))}
            </div>
          ) : null}
        </section>
      </div>
    </main>
  );
}
