// Pure-JS UTF-8 MD5 + Switchboard evaluation engine for browser-only Demo Mode.
// Mirrors backend/app/services/engine.py and backend/scripts/seed.py.

const STORAGE_KEY = "switchboard.demo.state.v1";
const KEY_PATTERN = /^[a-z0-9][a-z0-9_-]{1,99}$/;

function md5Hex(input) {
  const bytes = new TextEncoder().encode(input);
  const bitLen = bytes.length * 8;
  const paddedLen = Math.ceil((bytes.length + 9) / 64) * 64;
  const buf = new Uint8Array(paddedLen);
  buf.set(bytes);
  buf[bytes.length] = 0x80;
  const view = new DataView(buf.buffer);
  view.setUint32(paddedLen - 8, bitLen >>> 0, true);
  view.setUint32(paddedLen - 4, Math.floor(bitLen / 0x100000000), true);

  const S = [
    7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22,
    5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20,
    4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23,
    6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21,
  ];
  const K = new Uint32Array(64);
  for (let i = 0; i < 64; i++) {
    K[i] = Math.floor(Math.abs(Math.sin(i + 1)) * 0x100000000) >>> 0;
  }

  let a0 = 0x67452301;
  let b0 = 0xefcdab89;
  let c0 = 0x98badcfe;
  let d0 = 0x10325476;

  for (let offset = 0; offset < paddedLen; offset += 64) {
    const M = new Uint32Array(16);
    for (let j = 0; j < 16; j++) {
      M[j] = view.getUint32(offset + j * 4, true);
    }

    let A = a0;
    let B = b0;
    let C = c0;
    let D = d0;

    for (let i = 0; i < 64; i++) {
      let F;
      let g;
      if (i < 16) {
        F = (B & C) | (~B & D);
        g = i;
      } else if (i < 32) {
        F = (D & B) | (~D & C);
        g = (5 * i + 1) % 16;
      } else if (i < 48) {
        F = B ^ C ^ D;
        g = (3 * i + 5) % 16;
      } else {
        F = C ^ (B | ~D);
        g = (7 * i) % 16;
      }

      const temp = (A + F + K[i] + M[g]) >>> 0;
      A = D;
      D = C;
      C = B;
      B = (B + ((temp << S[i]) | (temp >>> (32 - S[i])))) >>> 0;
    }

    a0 = (a0 + A) >>> 0;
    b0 = (b0 + B) >>> 0;
    c0 = (c0 + C) >>> 0;
    d0 = (d0 + D) >>> 0;
  }

  return [a0, b0, c0, d0]
    .map((word) => {
      let hex = "";
      for (let b = 0; b < 4; b++) {
        hex += ((word >>> (b * 8)) & 0xff).toString(16).padStart(2, "0");
      }
      return hex;
    })
    .join("");
}

export function rolloutBucket(flagKey, userId) {
  const digest = md5Hex(`${flagKey}:${userId}`);
  return Number(BigInt(`0x${digest}`) % 100n);
}

function asNumber(value) {
  if (typeof value === "boolean" || value === null || value === undefined || value === "") {
    return null;
  }
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function ruleMatches(rule, attributes) {
  const attribute = rule.attribute;
  const operator = rule.operator;
  const values = (rule.values || []).map((v) => String(v));

  if (!Object.prototype.hasOwnProperty.call(attributes, attribute)) {
    return false;
  }

  const actual = attributes[attribute];
  const actualStr = typeof actual === "boolean" ? String(actual).toLowerCase() : String(actual);

  if (operator === "equals") return values.length > 0 && actualStr === values[0];
  if (operator === "not_equals") return values.length > 0 && actualStr !== values[0];
  if (operator === "in") return values.includes(actualStr);
  if (operator === "not_in") return !values.includes(actualStr);
  if (operator === "gt" || operator === "lt") {
    const left = asNumber(actual);
    const right = values.length > 0 ? asNumber(values[0]) : null;
    if (left === null || right === null) return false;
    return operator === "gt" ? left > right : left < right;
  }
  return false;
}

function evaluateFlagSnapshot(flag, userId, attributes) {
  const base = { flag_key: flag.key, user_id: userId, flag_version: flag.version };

  if (!flag.enabled) {
    return { ...base, enabled: false, reason: "FLAG_DISABLED", bucket: null };
  }
  if ((flag.targeted_users || []).includes(userId)) {
    return { ...base, enabled: true, reason: "TARGETED_USER", bucket: null };
  }
  for (const rule of flag.rules || []) {
    if (ruleMatches(rule, attributes)) {
      return { ...base, enabled: true, reason: "RULE_MATCH", bucket: null };
    }
  }
  const bucket = rolloutBucket(flag.key, userId);
  if (bucket < flag.rollout_percentage) {
    return { ...base, enabled: true, reason: "ROLLOUT_INCLUDED", bucket };
  }
  return { ...base, enabled: false, reason: "ROLLOUT_EXCLUDED", bucket };
}

function dedupeUsers(users = []) {
  const seen = new Set();
  const out = [];
  for (const u of users) {
    const trimmed = String(u || "").trim();
    if (trimmed && !seen.has(trimmed)) {
      seen.add(trimmed);
      out.push(trimmed);
    }
  }
  return out;
}

function createSeedState() {
  const now = new Date().toISOString();
  const flags = [
    {
      id: 1,
      key: "new-checkout",
      name: "New checkout flow",
      description: "Single-page checkout replacing the 3-step wizard.",
      enabled: true,
      rollout_percentage: 25,
      targeted_users: ["qa_team_1", "qa_team_2"],
      rules: [],
      version: 1,
      created_at: now,
      updated_at: now,
    },
    {
      id: 2,
      key: "dark-mode",
      name: "Dark mode",
      description: "Dark theme across the web app.",
      enabled: true,
      rollout_percentage: 100,
      targeted_users: [],
      rules: [],
      version: 1,
      created_at: now,
      updated_at: now,
    },
    {
      id: 3,
      key: "upi-autopay",
      name: "UPI AutoPay",
      description: "Recurring UPI mandates, India only.",
      enabled: true,
      rollout_percentage: 0,
      targeted_users: [],
      rules: [{ attribute: "country", operator: "equals", values: ["IN"] }],
      version: 1,
      created_at: now,
      updated_at: now,
    },
    {
      id: 4,
      key: "ai-recommendations",
      name: "AI product recommendations",
      description: "LLM-ranked recommendations for paid plans.",
      enabled: false,
      rollout_percentage: 10,
      targeted_users: [],
      rules: [{ attribute: "plan", operator: "in", values: ["pro", "enterprise"] }],
      version: 1,
      created_at: now,
      updated_at: now,
    },
  ];

  const audit = flags.map((f, idx) => ({
    id: idx + 1,
    flag_key: f.key,
    action: "created",
    details: { rollout_percentage: f.rollout_percentage },
    created_at: now,
  }));

  return { nextFlagId: 5, nextAuditId: 5, flags, audit };
}

let memoryState = null;

function loadState() {
  try {
    const raw = globalThis.localStorage?.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed?.flags) && Array.isArray(parsed?.audit)) {
        memoryState = parsed;
        return parsed;
      }
    }
  } catch {
    // Fallback to in-memory / seed state if storage is unavailable or corrupted
  }
  if (memoryState) return memoryState;
  const initial = createSeedState();
  saveState(initial);
  return initial;
}

function saveState(state) {
  memoryState = state;
  try {
    globalThis.localStorage?.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota errors in restricted browsing modes
  }
}

const evalCache = new Map();

export function resetDemoState() {
  evalCache.clear();
  const initial = createSeedState();
  saveState(initial);
  return [...initial.flags].sort((a, b) => b.id - a.id);
}

export const demoApi = {
  health: async () => ({ status: "ok", database: true, redis: true, demo: true }),

  listFlags: async () => [...loadState().flags].sort((a, b) => b.id - a.id),

  createFlag: async (data) => {
    const state = loadState();
    const key = String(data.key || "");
    if (!KEY_PATTERN.test(key)) {
      throw new Error("key: must start with lowercase alphanumeric and be 2-100 chars (a-z, 0-9, _, -)");
    }
    if (state.flags.some((f) => f.key === key)) {
      throw new Error(`Flag '${key}' already exists`);
    }
    const name = String(data.name || "").trim();
    if (!name) throw new Error("name: cannot be empty");

    const now = new Date().toISOString();
    const flag = {
      id: state.nextFlagId++,
      key,
      name,
      description: data.description || "",
      enabled: Boolean(data.enabled),
      rollout_percentage: Math.max(0, Math.min(100, Number(data.rollout_percentage ?? 0))),
      targeted_users: dedupeUsers(data.targeted_users || []),
      rules: (data.rules || []).filter((r) => r.attribute && r.values?.length),
      version: 1,
      created_at: now,
      updated_at: now,
    };

    state.flags.push(flag);
    state.audit.unshift({
      id: state.nextAuditId++,
      flag_key: flag.key,
      action: "created",
      details: { rollout_percentage: flag.rollout_percentage },
      created_at: now,
    });
    saveState(state);
    return flag;
  },

  updateFlag: async (key, data) => {
    const state = loadState();
    const idx = state.flags.findIndex((f) => f.key === key);
    if (idx === -1) throw new Error(`Flag '${key}' not found`);

    const current = state.flags[idx];
    const next = {
      ...current,
      name: data.name !== undefined ? String(data.name).trim() : current.name,
      description: data.description !== undefined ? data.description : current.description,
      rollout_percentage:
        data.rollout_percentage !== undefined
          ? Math.max(0, Math.min(100, Number(data.rollout_percentage)))
          : current.rollout_percentage,
      targeted_users:
        data.targeted_users !== undefined ? dedupeUsers(data.targeted_users) : current.targeted_users,
      rules:
        data.rules !== undefined
          ? data.rules.filter((r) => r.attribute?.trim() && r.values?.length)
          : current.rules,
    };

    if (!next.name) throw new Error("name: cannot be empty");

    const changes = {};
    for (const field of ["name", "description", "rollout_percentage", "targeted_users", "rules"]) {
      if (JSON.stringify(current[field]) !== JSON.stringify(next[field])) {
        changes[field] = { from: current[field], to: next[field] };
      }
    }

    if (Object.keys(changes).length === 0) {
      return current;
    }

    const now = new Date().toISOString();
    next.version = current.version + 1;
    next.updated_at = now;
    state.flags[idx] = next;
    state.audit.unshift({
      id: state.nextAuditId++,
      flag_key: key,
      action: "updated",
      details: { changes },
      created_at: now,
    });
    saveState(state);
    return next;
  },

  toggleFlag: async (key) => {
    const state = loadState();
    const idx = state.flags.findIndex((f) => f.key === key);
    if (idx === -1) throw new Error(`Flag '${key}' not found`);

    const current = state.flags[idx];
    const now = new Date().toISOString();
    const updated = {
      ...current,
      enabled: !current.enabled,
      version: current.version + 1,
      updated_at: now,
    };
    state.flags[idx] = updated;
    state.audit.unshift({
      id: state.nextAuditId++,
      flag_key: key,
      action: "toggled",
      details: { enabled: updated.enabled },
      created_at: now,
    });
    saveState(state);
    return updated;
  },

  deleteFlag: async (key) => {
    const state = loadState();
    const exists = state.flags.some((f) => f.key === key);
    if (!exists) throw new Error(`Flag '${key}' not found`);

    const now = new Date().toISOString();
    state.flags = state.flags.filter((f) => f.key !== key);
    state.audit.unshift({
      id: state.nextAuditId++,
      flag_key: key,
      action: "deleted",
      details: {},
      created_at: now,
    });
    saveState(state);
    return null;
  },

  evaluate: async (flagKey, userId, attributes = {}) => {
    const state = loadState();
    const flag = state.flags.find((f) => f.key === flagKey);
    if (!flag) throw new Error(`Flag '${flagKey}' not found`);

    const sortedAttrs = JSON.stringify(
      Object.keys(attributes)
        .sort()
        .reduce((acc, k) => {
          acc[k] = attributes[k];
          return acc;
        }, {}),
    );
    const cacheKey = `${flag.key}:v${flag.version}:${userId}:${sortedAttrs}`;
    if (evalCache.has(cacheKey)) {
      return { ...evalCache.get(cacheKey), cached: true };
    }

    const result = evaluateFlagSnapshot(flag, userId, attributes);
    evalCache.set(cacheKey, result);
    return { ...result, cached: false };
  },

  audit: async (flagKey, limit = 20) => {
    const state = loadState();
    const items = flagKey ? state.audit.filter((e) => e.flag_key === flagKey) : state.audit;
    return items.slice(0, limit);
  },
};
