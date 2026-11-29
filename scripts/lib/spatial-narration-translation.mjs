/**
 * Spatial Studio's arbitrary-text translation orchestration, adapted for tours.
 * Provenance: Navme_Dashboard src/services/poi-translate.js at
 * 1f061149298a5430ca2b9fd826952bcf6be70550. Reuses exact-text caching,
 * ordered chunking/retry and existing-result reuse, with source-version checks.
 * Google gtx / MyMemory are deliberately not enabled: commercial/retention
 * suitability has not been approved. The default is pinned MIT local M2M100.
 */
import { createHash, randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const LOCAL_TRANSLATION_MODEL = Object.freeze({
  model: 'facebook/m2m100_418M', revision: '55c2e61bbf05dfb8d7abccdc3fae6fc8512fd636', license: 'MIT',
  source: 'https://huggingface.co/facebook/m2m100_418M',
});
export const NARRATION_LANGUAGES = Object.freeze({ 'en-US': 'en', 'es-US': 'es', 'fr-FR': 'fr', ar: 'ar', 'zh-CN': 'zh', 'ja-JP': 'ja', 'pt-BR': 'pt' });
export const TRANSLATION_POLICY_VERSION = 'm2m100-sentences-glossary-v2';
export const DEFAULT_NARRATION_GLOSSARY = Object.freeze(['ConnectLabs', 'Connect Labs', 'Connect labs', 'MetaDigi Labs', 'NavMe', 'DNA', 'RNA', 'CRISPR', 'PCR', 'qPCR', 'NMR', 'MRI', 'HPLC', 'LC-MS', 'GC-MS', 'BSL-2']);
const fields = ['title', 'description', 'narration', 'audioDescription'];
const hash = value => createHash('sha256').update(value).digest('hex');
const abortError = () => Object.assign(new Error('Translation cancelled.'), { name: 'AbortError' });
const checkSignal = signal => { if (signal?.aborted) throw abortError(); };
let authoredCatalogPromise;

/** Read only literal authored data from the existing TypeScript source. No app
 * module execution, DOM imports, provider calls, or new translation dictionary.
 */
export async function loadAuthoredNarrationCatalog() {
  if (!authoredCatalogPromise) authoredCatalogPromise = (async () => {
    const filename = path.join(ROOT, 'src/lib/draft-tour-content.ts');
    const source = await readFile(filename, 'utf8');
    // Strict literal parser: strings/arrays/objects only, including TS's
    // unquoted property names and trailing commas. Never eval application code.
    function readLiteral(name) {
      const declaration = source.indexOf(`const ${name}`);
      if (declaration < 0) throw new Error(`Authored catalog ${name} is missing.`);
      let cursor = source.indexOf('=', declaration) + 1;
      function space() {
        while (true) {
          while (/\s/.test(source[cursor] || '') && cursor < source.length) cursor++;
          if (source.slice(cursor, cursor + 2) === '//') { cursor = source.indexOf('\n', cursor); if (cursor < 0) throw new Error('Unterminated catalog comment.'); }
          else if (source.slice(cursor, cursor + 2) === '/*') { const end = source.indexOf('*/', cursor + 2); if (end < 0) throw new Error('Unterminated catalog comment.'); cursor = end + 2; }
          else break;
        }
      }
      function string() {
        const start = cursor++;
        while (cursor < source.length) {
          if (source[cursor] === '\\') cursor += 2;
          else if (source[cursor++] === '"') return JSON.parse(source.slice(start, cursor));
        }
        throw new Error('Unterminated authored string.');
      }
      function value() {
        space();
        if (source[cursor] === '"') return string();
        const opening = source[cursor++], closing = opening === '[' ? ']' : opening === '{' ? '}' : '';
        if (!closing) throw new Error('Authored catalog permits literal strings, arrays and objects only.');
        const result = opening === '[' ? [] : {};
        while (true) {
          space(); if (source[cursor] === closing) { cursor++; return result; }
          if (opening === '[') result.push(value());
          else {
            const key = source[cursor] === '"' ? string() : /^[A-Za-z_$][\w$]*/.exec(source.slice(cursor))?.[0];
            if (!key || ['__proto__', 'constructor', 'prototype'].includes(key)) throw new Error('Invalid authored catalog key.');
            if (source[cursor] !== '"' && source.slice(cursor, cursor + key.length) === key) cursor += key.length;
            space(); if (source[cursor++] !== ':') throw new Error('Invalid authored catalog property.');
            result[key] = value();
          }
          space(); if (source[cursor] === ',') cursor++; else if (source[cursor] !== closing) throw new Error('Invalid authored catalog separator.');
        }
      }
      return value();
    }
    const stops = readLiteral('DRAFT_TOUR_STOPS');
    const titles = readLiteral('translatedTitles');
    return { stops, titles, source: 'src/lib/draft-tour-content.ts', sha256: hash(source) };
  })();
  return authoredCatalogPromise;
}

function hasProtectedTerms(source, translated, glossary) {
  const required = protectNarrationTerms(source, glossary).terms;
  const counts = new Map();
  for (const term of required) counts.set(term, (counts.get(term) || 0) + 1);
  return ![...counts].some(([term, count]) => {
    const flags = /^(Connect ?Labs|MetaDigi Labs|NavMe)$/i.test(term) ? 'gi' : 'g';
    return [...translated.matchAll(new RegExp(escapeRegex(term), flags))].length !== count;
  });
}

function authoredMatch(catalog, text, locale, field, glossary) {
  if (!catalog) return null;
  for (const stop of catalog.stops) {
    let translated;
    if (field === 'narration' && stop.scripts?.['en-US'] === text) translated = stop.scripts?.[locale];
    // Existing title translations also describe the same named place. Permit
    // only capitalization variants of that exact existing title, not fuzzy text.
    if (field !== 'narration' && stop.title?.toLocaleLowerCase('en') === text.toLocaleLowerCase('en')) translated = catalog.titles[stop.id]?.[locale] || stop.title;
    if (typeof translated !== 'string' || !translated.trim()) continue;
    // Documented proper-name mapping already used in the authored Arabic text.
    // Preserve the original English company identifier for narration consumers.
    if (/Connect Labs/i.test(text)) translated = translated.replaceAll('كونكت لابز', 'Connect Labs');
    // Authored drafts still must respect the current protected terminology.
    // Capitalization variants of the company are the documented exception.
    if (!hasProtectedTerms(text, translated, glossary)) continue;
    return { text: translated, id: stop.id, source: catalog.source, sha256: catalog.sha256 };
  }
  return null;
}

export function translationSourceHash(source) {
  return hash(JSON.stringify(Object.fromEntries(fields.map(field => [field, String(source?.[field] ?? '')]))));
}

/** Byte-safe, one-paragraph chunks. The default local cap also limits tokens.
 * Corrects Spatial's 450-JS-character MyMemory chunks (which can exceed 500 bytes).
 */
export function chunkTranslationText(text, maxBytes = 500) {
  if (!Number.isInteger(maxBytes) || maxBytes < 8 || maxBytes > 4500) throw new Error('Invalid translation byte limit.');
  const chunks = [];
  for (const paragraph of String(text ?? '').trim().split(/\n\s*\n/)) {
    let rest = paragraph.trim();
    while (rest) {
      let bytes = 0, end = 0;
      for (const character of rest) {
        const next = Buffer.byteLength(character);
        if (bytes + next > maxBytes) break;
        bytes += next; end += character.length;
      }
      if (!end) throw new Error('Translation byte limit is too small.');
      if (end < rest.length) {
        const window = rest.slice(0, end);
        const sentence = Math.max(window.lastIndexOf('. '), window.lastIndexOf('! '), window.lastIndexOf('? '), window.lastIndexOf('; '));
        const whitespace = window.lastIndexOf(' ');
        if (sentence > end * 0.4) end = sentence + 1;
        else if (whitespace > end * 0.4) end = whitespace;
      }
      chunks.push(rest.slice(0, end).trim());
      rest = rest.slice(end).trim();
    }
  }
  return chunks;
}

function escapeRegex(value) { return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }

/** Terms are restored exactly and their counts checked. A dropped marker fails
 * closed; the worker must not save a guessed company/room/scientific term.
 */
export function protectNarrationTerms(text, glossary = DEFAULT_NARRATION_GLOSSARY) {
  const roomNumbers = String(text).match(/\b[A-Z]{1,3}[-–]\d{1,3}(?:[-–][A-Z0-9]{1,3})?\b/g) || [];
  const terms = [...new Set([...glossary, ...roomNumbers].map(String).filter(Boolean))].sort((a, b) => b.length - a.length);
  const entries = [];
  const pattern = terms.length ? new RegExp(terms.map(escapeRegex).join('|'), 'g') : null;
  const masked = pattern ? String(text).replace(pattern, original => {
    const token = `ZXQ${entries.length}QXZ`;
    entries.push({ token, original });
    return token;
  }) : String(text);
  return {
    text: masked,
    terms: entries.map(entry => entry.original),
    restore(translated) {
      let restored = String(translated);
      for (const { token, original } of entries) {
        // Some tokenizers insert spaces between ASCII marker components.
        // M2M100 sometimes removes the final sentinel Z on short Arabic input.
        // The full unique ZXQ<n>QX prefix must survive exactly once; accepting
        // only this bounded suffix normalization cannot invent/change a term.
        const marker = new RegExp(token.slice(0, -1).split('').map(escapeRegex).join('\\s*') + '(?:\\s*Z)?', 'g');
        const matches = [...restored.matchAll(marker)];
        if (matches.length !== 1) throw new Error(`Local translation did not preserve protected term ${original}; administrator-reviewed translation is required.`);
        restored = restored.replace(marker, () => original);
      }
      if (/ZXQ\s*\d+\s*QXZ/.test(restored)) throw new Error('Unresolved protected translation term.');
      return restored.trim();
    },
  };
}

function createLocalModel(options) {
  let child = null, ready = null, pending = null, buffer = '', sequence = 0, closing = false;
  const timeoutMs = options.timeoutMs ?? 180000;
  function stop(error = new Error('Local translation process stopped.')) {
    const process = child; child = null; ready = null;
    if (pending) { const item = pending; pending = null; clearTimeout(item.timer); item.reject(error); }
    if (process && !process.killed) process.kill('SIGTERM');
  }
  function start() {
    if (ready) return ready;
    if (closing) throw new Error('Translator is closed.');
    ready = new Promise((resolve, reject) => {
      buffer = '';
      const process = spawn(options.python || path.join(ROOT, '.cache/preview-speech/venv/bin/python'), [path.join(ROOT, 'scripts/local-narration-translation.py'), '--model-dir', options.modelDir || path.join(ROOT, '.cache/narration-translation/model')], {
        cwd: ROOT, env: { ...globalThis.process.env, HF_HUB_OFFLINE: '1', TRANSFORMERS_OFFLINE: '1', PYTHONUNBUFFERED: '1' }, stdio: ['pipe', 'pipe', 'pipe'],
      });
      child = process;
      let stderr = '';
      const startup = setTimeout(() => { reject(new Error('Local translation model startup timed out.')); stop(); }, timeoutMs);
      process.stderr.on('data', data => { stderr = (stderr + data).slice(-4000); });
      process.stdout.on('data', data => {
        buffer += data;
        if (buffer.length > 2_000_000) return stop(new Error('Local translation response exceeded limit.'));
        let newline;
        while ((newline = buffer.indexOf('\n')) >= 0) {
          const line = buffer.slice(0, newline); buffer = buffer.slice(newline + 1);
          let row; try { row = JSON.parse(line); } catch { continue; }
          if (row.ready) { clearTimeout(startup); resolve(); }
          else if (pending && row.id === pending.id) {
            const item = pending; pending = null; clearTimeout(item.timer);
            if (row.error) item.reject(new Error(row.error));
            else item.resolve(String(row.text || ''));
          }
        }
      });
      process.on('error', error => { clearTimeout(startup); reject(error); if (child === process) stop(error); });
      process.on('exit', code => { clearTimeout(startup); const error = new Error(`Local translation process exited (${code}): ${stderr.slice(-1500)}`); reject(error); if (child === process) stop(error); });
    });
    return ready;
  }
  return {
    async translate(text, target, signal) {
      checkSignal(signal);
      const cancel = () => stop(abortError());
      signal?.addEventListener('abort', cancel, { once: true });
      try {
        await start(); checkSignal(signal);
        return await new Promise((resolve, reject) => {
          const id = ++sequence;
          const timer = setTimeout(() => stop(new Error('Local translation timed out.')), timeoutMs);
          pending = { id, resolve, reject, timer };
          child.stdin.write(JSON.stringify({ id, text, target }) + '\n');
        });
      } finally { signal?.removeEventListener('abort', cancel); }
    },
    close() { closing = true; stop(); },
    status: () => ({ provider: 'local-m2m100', processOnline: Boolean(child), model: LOCAL_TRANSLATION_MODEL }),
  };
}

export function createNarrationTranslator(options = {}) {
  const provider = options.provider || 'local-m2m100';
  if (!['local-m2m100', 'reviewed'].includes(provider)) throw new Error('External Spatial translation endpoints remain disabled: commercial usage and data-processing suitability are not approved. Use local-m2m100 or administrator-reviewed translations.');
  const cacheDir = options.cacheDir || path.join(ROOT, '.cache/narration-translation/translations');
  function validateGlossary(value) {
    if (value && (!Array.isArray(value) || value.length > 200 || value.some(term => typeof term !== 'string' || !term.trim() || term.length > 256))) throw new Error('Glossary must contain at most 200 nonempty scientific/company terms of at most 256 characters.');
  }
  validateGlossary(options.glossary);
  const model = options.backend || (provider === 'local-m2m100' ? createLocalModel(options) : null);
  const cache = new Map(), inflight = new Map();
  let tail = Promise.resolve(), closed = false;
  const stats = { hits: 0, generated: 0, authoredHits: 0, sourceRejected: 0 };
  const glossary = [...new Set([...DEFAULT_NARRATION_GLOSSARY, ...(options.glossary || [])])].sort();
  const glossaryHash = hash(JSON.stringify(glossary));
  let lastGlossaryHash = glossaryHash;
  async function segment(text, target, signal, activeGlossaryHash = glossaryHash) {
    const key = hash(JSON.stringify({ text, source: 'en', target, model: LOCAL_TRANSLATION_MODEL, glossaryHash: activeGlossaryHash, policyVersion: TRANSLATION_POLICY_VERSION, format: 3 }));
    if (cache.has(key)) { stats.hits++; return cache.get(key); }
    if (inflight.has(key)) return inflight.get(key);
    const task = (async () => {
      try {
        const saved = JSON.parse(await readFile(path.join(cacheDir, `${key}.json`), 'utf8'));
        if (saved.key === key && typeof saved.text === 'string' && saved.text.trim()) { stats.hits++; cache.set(key, saved.text); return saved.text; }
      } catch { /* Missing/corrupt caches are recomputed, never accepted. */ }
      let result, lastError;
      for (let attempt = 0; attempt < 2; attempt++) {
        checkSignal(signal);
        try { result = await model.translate(text, target, signal); if (!result?.trim()) throw new Error('Local model returned an empty translation.'); break; }
        catch (error) { lastError = error; if (error.name === 'AbortError' || signal?.aborted || /protected term|token limit/.test(error.message)) throw error; }
      }
      if (!result) throw lastError;
      stats.generated++;
      await mkdir(cacheDir, { recursive: true });
      const destination = path.join(cacheDir, `${key}.json`), temporary = `${destination}.${randomUUID()}.tmp`;
      await writeFile(temporary, JSON.stringify({ key, text: result, provider, model: LOCAL_TRANSLATION_MODEL, createdAt: new Date().toISOString() }), { mode: 0o600 });
      await rename(temporary, destination);
      cache.set(key, result); return result;
    })();
    inflight.set(key, task);
    try { return await task; } finally { inflight.delete(key); }
  }
  async function perform(source, callOptions) {
    if (closed) throw new Error('Translator is closed.');
    const signal = callOptions.signal;
    validateGlossary(callOptions.glossary);
    const activeGlossary = [...new Set([...glossary, ...(callOptions.glossary || [])])].sort();
    const activeGlossaryHash = hash(JSON.stringify(activeGlossary));
    lastGlossaryHash = activeGlossaryHash;
    checkSignal(signal);
    if (!source || fields.some(field => typeof source[field] !== 'string' || source[field].length > 10000) || !source.narration.trim() || !source.title.trim()) throw new Error('English translation source is invalid.');
    const sourceHash = translationSourceHash(source);
    if (callOptions.sourceHash && callOptions.sourceHash !== sourceHash) { stats.sourceRejected++; throw new Error('English source version changed before translation.'); }
    const reviewed = callOptions.reviewedTranslations || options.reviewedTranslations;
    if (provider === 'reviewed') {
      if (!reviewed || reviewed.sourceHash !== sourceHash || !reviewed.reviewedBy || !reviewed.reviewedAt) throw new Error('Administrator-reviewed translations with a matching English source hash are required.');
      const result = { 'en-US': { ...source } };
      for (const locale of Object.keys(NARRATION_LANGUAGES).slice(1)) {
        const track = reviewed.tracks?.[locale];
        if (!track || fields.some(field => typeof track[field] !== 'string' || (source[field].trim() && !track[field].trim()))) throw new Error(`Reviewed translation missing for ${locale}.`);
        if (fields.some(field => !hasProtectedTerms(source[field], track[field], activeGlossary))) throw new Error(`Reviewed translation did not preserve protected terminology for ${locale}.`);
        result[locale] = { ...track, translationReview: { reviewedBy: reviewed.reviewedBy, reviewedAt: reviewed.reviewedAt, sourceHash } };
      }
      return result;
    }
    const existing = callOptions.existing;
    const catalog = options.authoredCatalog === false ? null : await loadAuthoredNarrationCatalog();
    const reuse = existing?.sourceHash === sourceHash && existing?.glossaryHash === activeGlossaryHash && existing?.modelRevision === LOCAL_TRANSLATION_MODEL.revision && existing?.policyVersion === TRANSLATION_POLICY_VERSION ? existing.tracks : null;
    const result = { 'en-US': { ...source } };
    for (const [locale, target] of Object.entries(NARRATION_LANGUAGES).slice(1)) {
      checkSignal(signal);
      const track = { title: '', description: '', narration: '', audioDescription: '' };
      const fieldSources = {};
      for (const field of fields) {
        const text = source[field];
        if (!text.trim()) continue;
        const authored = authoredMatch(catalog, text, locale, field, activeGlossary);
        if (authored) {
          track[field] = authored.text;
          fieldSources[field] = { provider: 'existing-authored-draft', catalogId: authored.id, catalogSource: authored.source, catalogSha256: authored.sha256, reviewRequired: true };
          stats.authoredHits++;
          continue;
        }
        if (typeof reuse?.[locale]?.[field] === 'string' && reuse[locale][field].trim() && hasProtectedTerms(text, reuse[locale][field], activeGlossary)) { track[field] = reuse[locale][field]; continue; }
        const protectedText = protectNarrationTerms(text, activeGlossary);
        if (!protectedText.text.replace(/ZXQ\d+QXZ/g, '').trim()) { track[field] = text; continue; }
        // Narration sentences are independent alignment units for speech too.
        // Avoid long-paragraph decoder repetition and preserve sentence order.
        const sentences = [...new Intl.Segmenter('en', { granularity: 'sentence' }).segment(protectedText.text)].map(part => part.segment.trim()).filter(Boolean);
        const chunks = sentences.flatMap(sentence => chunkTranslationText(sentence, 500));
        const outputs = [];
        for (const chunk of chunks) outputs.push(await segment(chunk, target, signal, activeGlossaryHash));
        track[field] = protectedText.restore(outputs.join('\n\n'));
        if (!hasProtectedTerms(text, track[field], activeGlossary)) throw new Error(`Local translation did not preserve protected terminology for ${locale} ${field}.`);
        fieldSources[field] = { provider, modelRevision: LOCAL_TRANSLATION_MODEL.revision, policyVersion: TRANSLATION_POLICY_VERSION, reviewRequired: true };
        if (!track[field]) throw new Error(`Local translation omitted ${locale} ${field}.`);
      }
      track.translationReview = { status: 'review-required', sourceHash, glossaryHash: activeGlossaryHash, modelRevision: LOCAL_TRANSLATION_MODEL.revision, policyVersion: TRANSLATION_POLICY_VERSION, provider, fieldSources, generatedAt: new Date().toISOString() };
      result[locale] = track;
      options.onProgress?.({ language: locale, completed: Object.keys(result).length, total: 7 });
    }
    return result;
  }
  return {
    translate(source, callOptions = {}) {
      const task = tail.then(() => perform(source, callOptions));
      tail = task.catch(() => {}); return task;
    },
    close() { closed = true; model?.close?.(); },
    status() { return { provider, ...stats, glossaryHash: lastGlossaryHash, policyVersion: TRANSLATION_POLICY_VERSION, closed, ...(model?.status?.() || {}) }; },
  };
}
