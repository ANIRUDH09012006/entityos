import {readFile} from 'node:fs/promises';

const registryUrl = new URL('./source_registry.json', import.meta.url);

export function normalizeEvidence(record) {
  return {
    sourceId: record.sourceId || null,
    provider: String(record.provider || record.type || 'Unknown').slice(0, 80),
    url: typeof record.url === 'string' ? record.url : null,
    title: typeof record.title === 'string' ? record.title.slice(0, 500) : '',
    name: typeof record.name === 'string' ? record.name.slice(0, 200) : '',
    fields: Array.isArray(record.fields) ? record.fields.slice(0, 50).map(field => ({
      category: String(field.category || 'Unclassified').slice(0, 80),
      text: String(field.text || '').slice(0, 1200),
      ...(field.year ? {year: field.year} : {}),
    })) : [],
    snippet: typeof record.snippet === 'string' ? record.snippet.slice(0, 2200) : '',
    retrievedAt: record.retrievedAt || new Date().toISOString(),
    verificationStatus: record.verified || 'Unverified',
  };
}

export class SourceEngine {
  constructor({timeoutMs = 15000, retries = 1, cacheTtlMs = 300000} = {}) {
    this.timeoutMs = timeoutMs;
    this.retries = retries;
    this.cacheTtlMs = cacheTtlMs;
    this.cache = new Map();
    this.pending = new Map();
    this.nextAllowed = new Map();
    this.health = new Map();
  }

  async loadRegistry() {
    if (this.registry) return this.registry;
    this.registry = JSON.parse(await readFile(registryUrl, 'utf8'));
    return this.registry;
  }

  async execute(sourceId, adapter, input = {}) {
    if (typeof adapter !== 'function') throw new Error(`No adapter for ${sourceId}`);
    const key = JSON.stringify([sourceId, input]);
    const cached = this.cache.get(key);
    if (cached && Date.now() - cached.at < this.cacheTtlMs) return cached.value;
    if (this.pending.has(key)) return this.pending.get(key);

    const task = (async () => {
      const now = Date.now();
      const delay = Math.max(0, (this.nextAllowed.get(sourceId) || 0) - now);
      if (delay) await new Promise(resolve => setTimeout(resolve, delay));
      this.nextAllowed.set(sourceId, Date.now() + 1000);

      let lastError;
      for (let attempt = 0; attempt <= this.retries; attempt++) {
        try {
          const value = await Promise.race([
            adapter(input),
            new Promise((_, reject) => setTimeout(() => reject(new Error('Source request timed out')), this.timeoutMs)),
          ]);
          const normalized = Array.isArray(value)
            ? value.map(normalizeEvidence)
            : value && Array.isArray(value.results)
              ? {...value, results: value.results.map(normalizeEvidence)}
              : value;
          this.health.set(sourceId, {status: 'healthy', lastSuccessAt: new Date().toISOString(), lastError: null});
          this.cache.set(key, {at: Date.now(), value: normalized});
          while (this.cache.size > 500) this.cache.delete(this.cache.keys().next().value);
          return normalized;
        } catch (error) {
          lastError = error;
          this.health.set(sourceId, {status: 'degraded', lastSuccessAt: this.health.get(sourceId)?.lastSuccessAt || null, lastError: error.message});
          if (attempt < this.retries) await new Promise(resolve => setTimeout(resolve, 250 * (attempt + 1)));
        }
      }
      throw lastError;
    })();
    this.pending.set(key, task);
    try {
      return await task;
    } finally {
      if (this.pending.get(key) === task) this.pending.delete(key);
    }
  }

  async coverage() {
    const registry = await this.loadRegistry();
    if (registry.summary) return {...registry.summary, health: Object.fromEntries(this.health)};
    const unique = new Map();
    for (const resource of registry.resources) {
      try {
        const url = new URL(resource.url);
        const normalized = `${url.protocol}//${url.hostname.replace(/^www\./, '')}${url.pathname === '/' ? '' : url.pathname.replace(/\/$/, '')}`;
        if (!unique.has(normalized)) unique.set(normalized, resource);
      } catch {
        if (!unique.has(resource.url)) unique.set(resource.url, resource);
      }
    }
    const resources = [...unique.values()];
    const count = field => value => resources.filter(resource => resource[field] === value).length;
    const c = count('integration_status');
    return {
      discovered: registry.resources.length,
      unique: resources.length,
      freeWithoutRegistration: resources.filter(r => r.pricing === 'free' && r.registration === 'not required').length,
      freeWithRegistration: resources.filter(r => r.pricing === 'free' && r.registration === 'required').length,
      freemium: resources.filter(r => r.pricing === 'freemium').length,
      paidOnly: resources.filter(r => r.pricing === 'paid-only').length,
      freeApis: resources.filter(r => r.free_api === 'yes').length,
      localInstall: resources.filter(r => r.local_install === 'yes').length,
      inactive: resources.filter(r => r.test_status === 'inactive').length,
      eligibleCandidates: c('eligible-candidate'),
      integrated: c('integrated'),
      remainingCandidates: resources.filter(r => ['eligible-candidate', 'unverified-candidate'].includes(r.integration_status)).length,
      coveragePercentage: resources.length ? Number((c('integrated') / resources.length * 100).toFixed(2)) : 0,
      health: Object.fromEntries(this.health),
    };
  }
}
