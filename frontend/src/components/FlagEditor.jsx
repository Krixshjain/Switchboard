import { useState } from "react";
import { api } from "../api.js";
import Toggle from "./Toggle.jsx";
import RulesEditor from "./RulesEditor.jsx";
import EvaluatePanel from "./EvaluatePanel.jsx";
import AuditLog from "./AuditLog.jsx";

const toForm = (flag) => ({
  name: flag.name,
  description: flag.description,
  rollout_percentage: flag.rollout_percentage,
  targeted_users: flag.targeted_users.join(", "),
  rules: flag.rules.map((r) => ({ ...r, values: r.values.join(", ") })),
});

const splitList = (text) =>
  text
    .split(/[,\n]/)
    .map((s) => s.trim())
    .filter(Boolean);

export default function FlagEditor({ flag, onSaved, onDeleted, onToggle }) {
  const [form, setForm] = useState(() => toForm(flag));
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState(null);

  const set = (field) => (value) => setForm((f) => ({ ...f, [field]: value }));
  const dirty = JSON.stringify(form) !== JSON.stringify(toForm(flag));

  const save = async () => {
    setSaving(true);
    setMessage(null);
    try {
      const updated = await api.updateFlag(flag.key, {
        name: form.name,
        description: form.description,
        rollout_percentage: Number(form.rollout_percentage),
        targeted_users: splitList(form.targeted_users),
        rules: form.rules.map((r) => ({ ...r, values: splitList(r.values) })),
      });
      onSaved(updated);
      setForm(toForm(updated));
      setMessage({ type: "good", text: `Saved · version ${updated.version}` });
    } catch (e) {
      setMessage({ type: "bad", text: e.message });
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    if (!window.confirm(`Delete flag "${flag.key}"? SDKs will start receiving 404s.`)) return;
    try {
      await api.deleteFlag(flag.key);
      onDeleted(flag.key);
    } catch (e) {
      setMessage({ type: "bad", text: e.message });
    }
  };

  return (
    <div className="editor">
      <div className="editor-head">
        <div>
          <div className="editor-tags">
            <code className="key-chip">#{flag.key}</code>
            <span className="muted small mono">v{flag.version}</span>
            <span className="muted small">Updated {new Date(flag.updated_at).toLocaleString()}</span>
          </div>
          <h1>{flag.name}</h1>
        </div>
        <div className="kill-switch">
          <div className="kill-copy">
            <span className="kicker">Kill switch</span>
            <span className={flag.enabled ? "status on" : "status"}>
              {flag.enabled ? "Serving live" : "Off for everyone"}
            </span>
          </div>
          <Toggle checked={flag.enabled} onChange={onToggle} label="Kill switch" />
        </div>
      </div>

      <div className="grid">
        <div className="card">
          <h2>Configuration</h2>
          <label className="field">
            <span>Display name</span>
            <input className="input" value={form.name} onChange={(e) => set("name")(e.target.value)} />
          </label>
          <label className="field">
            <span>Description</span>
            <textarea
              className="input"
              rows={2}
              value={form.description}
              onChange={(e) => set("description")(e.target.value)}
            />
          </label>

          <div className="field">
            <div className="field-inline">
              <span>Percentage rollout</span>
              <strong className="accent mono">{form.rollout_percentage}%</strong>
            </div>
            <input
              type="range"
              min="0"
              max="100"
              value={form.rollout_percentage}
              onChange={(e) => set("rollout_percentage")(Number(e.target.value))}
            />
            <p className="hint">
              Users whose bucket <code className="mono">MD5(key:user_id) % 100</code> is below this
              cutoff receive the flag. Raising it never drops existing users.
            </p>
          </div>

          <label className="field">
            <span>Always-on users</span>
            <textarea
              className="input mono"
              rows={2}
              placeholder="user_1, qa_team"
              value={form.targeted_users}
              onChange={(e) => set("targeted_users")(e.target.value)}
            />
          </label>

          <RulesEditor rules={form.rules} onChange={set("rules")} />

          <div className="actions">
            <button type="button" className="btn primary pill-btn" disabled={!dirty || saving} onClick={save}>
              <span>{saving ? "Saving…" : "Save changes"}</span>
              <span className="btn-circle" aria-hidden="true">
                →
              </span>
            </button>
            <button
              type="button"
              className="btn ghost pill-btn"
              disabled={!dirty}
              onClick={() => setForm(toForm(flag))}
            >
              Reset
            </button>
            <span className="spacer" />
            <button type="button" className="btn danger pill-btn" onClick={remove}>
              Delete
            </button>
          </div>
          {message && <p className={`msg ${message.type}`}>{message.text}</p>}
        </div>

        <div className="stack">
          <EvaluatePanel flag={flag} />
          <AuditLog flagKey={flag.key} version={flag.version} />
        </div>
      </div>
    </div>
  );
}
