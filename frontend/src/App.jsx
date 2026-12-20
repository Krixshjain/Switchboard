import { useCallback, useEffect, useMemo, useState } from "react";
import { api, IS_DEMO_MODE, resetDemoState } from "./api.js";
import FlagList from "./components/FlagList.jsx";
import FlagEditor from "./components/FlagEditor.jsx";
import CreateFlagModal from "./components/CreateFlagModal.jsx";

const FILTERS = [
  ["all", "All Flags"],
  ["serving", "Serving"],
  ["paused", "Paused"],
  ["targeted", "Targeted"],
];

export default function App() {
  const [flags, setFlags] = useState([]);
  const [selectedKey, setSelectedKey] = useState(null);
  const [health, setHealth] = useState(null);
  const [showCreate, setShowCreate] = useState(false);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("all");

  const refresh = useCallback(async () => {
    try {
      const list = await api.listFlags();
      setFlags(list);
      setError("");
      setSelectedKey((current) =>
        current && list.some((f) => f.key === current) ? current : list[0]?.key ?? null,
      );
    } catch (e) {
      setError(e.message);
    }
  }, []);

  useEffect(() => {
    refresh();
    const loadHealth = () => api.health().then(setHealth).catch(() => setHealth(null));
    loadHealth();
    const id = setInterval(loadHealth, 10000);
    return () => clearInterval(id);
  }, [refresh]);

  const replaceFlag = (updated) =>
    setFlags((list) => list.map((f) => (f.key === updated.key ? updated : f)));

  const handleToggle = async (key) => {
    try {
      replaceFlag(await api.toggleFlag(key));
    } catch (e) {
      setError(e.message);
    }
  };

  const handleCreated = (flag) => {
    setFlags((list) => [flag, ...list]);
    setSelectedKey(flag.key);
    setShowCreate(false);
  };

  const handleDeleted = (key) => {
    const remaining = flags.filter((f) => f.key !== key);
    setFlags(remaining);
    setSelectedKey(remaining[0]?.key ?? null);
  };

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return flags.filter((f) => {
      if (filter === "serving" && !f.enabled) return false;
      if (filter === "paused" && f.enabled) return false;
      if (filter === "targeted" && !f.rules?.length && !f.targeted_users?.length) return false;
      if (!q) return true;
      return f.key.includes(q) || f.name.toLowerCase().includes(q);
    });
  }, [flags, query, filter]);

  const selected = flags.find((f) => f.key === selectedKey) || null;
  const enabledCount = flags.filter((f) => f.enabled).length;
  const targetedCount = flags.filter((f) => f.rules?.length || f.targeted_users?.length).length;

  return (
    <div className="shell">
      <header className="topbar">
        <div className="brand" aria-label="Switchboard">
          <span className="brand-stack">
            <span>SWITCH</span>
            <span>BOARD</span>
          </span>
        </div>

        <nav className="topnav" aria-label="Filter flags">
          {FILTERS.map(([id, label]) => (
            <button
              key={id}
              type="button"
              className={`nav-tab ${filter === id ? "active" : ""}`}
              onClick={() => setFilter(id)}
            >
              {label}
            </button>
          ))}
        </nav>

        <div className="topbar-actions">
          <label className="search-pill">
            <svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
              <circle cx="9" cy="9" r="5.75" stroke="currentColor" strokeWidth="1.6" />
              <path d="M13.5 13.5L17 17" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
            </svg>
            <input
              placeholder="Search flags"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </label>
          <HealthBadge health={health} />
          {IS_DEMO_MODE && (
            <button
              type="button"
              className="btn ghost pill-btn"
              onClick={() => {
                const seeded = resetDemoState();
                setFlags(seeded);
                setSelectedKey(seeded[0]?.key ?? null);
                setFilter("all");
                setQuery("");
                setError("");
              }}
            >
              Reset
            </button>
          )}
          <button type="button" className="btn primary pill-btn" onClick={() => setShowCreate(true)}>
            <span>New flag</span>
            <span className="btn-circle" aria-hidden="true">
              +
            </span>
          </button>
        </div>
      </header>

      {error && (
        <div className="banner" role="alert">
          <span>{error}</span>
          <button type="button" className="link" onClick={() => setError("")}>
            Dismiss
          </button>
        </div>
      )}

      <main className="layout">
        <aside className="sidebar">
          <div className="bento-hero">
            <h2 className="hero-display">
              <span className="hero-line">
                <span>SHIP</span>
                <svg className="hero-arrow" viewBox="0 0 88 16" fill="none" aria-hidden="true">
                  <path d="M2 8H84" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
                  <path
                    d="M78 3L85 8L78 13"
                    stroke="currentColor"
                    strokeWidth="1.6"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              </span>
              <span>EVERYTHING</span>
              <span>SAFELY</span>
            </h2>
            <p className="hero-copy">
              Decouple code deploys from releases. Test with QA first, target attributes, and ramp traffic without redeploying.
            </p>
          </div>

          <div className="directory-card">
            <div className="directory-head">
              <span className="kicker">Directory</span>
              <span className="muted small">
                {visible.length} of {flags.length}
              </span>
            </div>
            <FlagList
              flags={visible}
              selectedKey={selectedKey}
              onSelect={setSelectedKey}
              onToggle={handleToggle}
            />
          </div>

          <div className="swatch-row">
            <button
              type="button"
              className={`swatch-tile charcoal ${filter === "serving" ? "active" : ""}`}
              onClick={() => setFilter((f) => (f === "serving" ? "all" : "serving"))}
            >
              <span className="swatch-value">{enabledCount}</span>
              <span className="swatch-tag">#SERVING</span>
            </button>
            <button
              type="button"
              className={`swatch-tile sage ${filter === "targeted" ? "active" : ""}`}
              onClick={() => setFilter((f) => (f === "targeted" ? "all" : "targeted"))}
            >
              <span className="swatch-value">{targetedCount}</span>
              <span className="swatch-tag">#TARGETED</span>
            </button>
          </div>
        </aside>

        <section className="content">
          {selected ? (
            <FlagEditor
              key={selected.key}
              flag={selected}
              onSaved={replaceFlag}
              onDeleted={handleDeleted}
              onToggle={() => handleToggle(selected.key)}
            />
          ) : (
            <div className="empty">
              <p className="kicker">No selection</p>
              <h2>Nothing selected here</h2>
              <p>Create a new feature flag or clear your search filter to inspect a rollout.</p>
              <button type="button" className="btn primary pill-btn" onClick={() => setShowCreate(true)}>
                <span>Create flag</span>
                <span className="btn-circle" aria-hidden="true">
                  +
                </span>
              </button>
            </div>
          )}
        </section>
      </main>

      {showCreate && (
        <CreateFlagModal onClose={() => setShowCreate(false)} onCreated={handleCreated} />
      )}
    </div>
  );
}

function HealthBadge({ health }) {
  if (IS_DEMO_MODE) return <span className="pill demo">Demo · Browser</span>;
  if (!health) return <span className="pill bad">API offline</span>;
  if (health.status === "ok") return <span className="pill good">Systems OK</span>;
  return (
    <span className="pill warn">
      Degraded · {health.redis ? "" : "Redis down"}
      {health.database ? "" : " DB down"}
    </span>
  );
}
