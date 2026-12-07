// Persistence adapter for Orbital Synth patches.
// Uses the Go backend (/api/patches) when available, with automatic localStorage fallback.

const LOCAL_KEY = 'orbital-synth:patches:v1';

function readLocal() {
  try {
    const raw = localStorage.getItem(LOCAL_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeLocal(patches) {
  try {
    localStorage.setItem(LOCAL_KEY, JSON.stringify(patches));
  } catch {
    // Ignore storage quota errors
  }
}

function slugify(name) {
  const s = name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^[-_]+|[-_]+$/g, '')
    .slice(0, 48);
  return s || `patch-${Date.now()}`;
}

export class PatchStorage {
  constructor() {
    this.backendOnline = false;
  }

  async checkHealth() {
    try {
      const res = await fetch('/api/health', { cache: 'no-store' });
      this.backendOnline = res.ok;
    } catch {
      this.backendOnline = false;
    }
    return this.backendOnline;
  }

  async list() {
    if (this.backendOnline) {
      try {
        const res = await fetch('/api/patches', { cache: 'no-store' });
        if (res.ok) {
          const body = await res.json();
          return Array.isArray(body.patches) ? body.patches : [];
        }
      } catch {
        this.backendOnline = false;
      }
    }
    return readLocal();
  }

  async save(name, data, id = '') {
    if (this.backendOnline) {
      try {
        const res = await fetch('/api/patches', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id, name, data }),
        });
        if (res.ok) {
          return await res.json();
        }
        const err = await res.json().catch(() => ({ error: 'Failed to save patch' }));
        throw new Error(err.error || 'Failed to save patch');
      } catch (e) {
        if (e instanceof TypeError) {
          this.backendOnline = false;
        } else {
          throw e;
        }
      }
    }

    const patches = readLocal();
    const patch = {
      id: id || slugify(name),
      name: name.trim(),
      updatedAt: new Date().toISOString(),
      data,
    };
    const idx = patches.findIndex((p) => p.id === patch.id);
    if (idx >= 0) patches[idx] = patch;
    else patches.unshift(patch);
    writeLocal(patches);
    return patch;
  }

  async remove(id) {
    if (this.backendOnline) {
      try {
        const res = await fetch(`/api/patches/${encodeURIComponent(id)}`, {
          method: 'DELETE',
        });
        if (res.ok || res.status === 404) return true;
      } catch {
        this.backendOnline = false;
      }
    }
    const next = readLocal().filter((p) => p.id !== id);
    writeLocal(next);
    return true;
  }
}
