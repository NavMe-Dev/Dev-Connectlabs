import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createNarrationTranslator, chunkTranslationText, protectNarrationTerms, translationSourceHash, LOCAL_TRANSLATION_MODEL, loadAuthoredNarrationCatalog } from './spatial-narration-translation.mjs';

const source = { title: 'C-3', narration: 'Welcome to Connect Labs. Use PCR in room C-3.', description: '', audioDescription: '' };
async function temporary(fn) { const dir = await mkdtemp(path.join(tmpdir(), 'narration-translate-')); try { await fn(dir); } finally { await rm(dir, { recursive: true, force: true }); } }

test('chunks obey UTF-8 byte maximum, split paragraphs and retain Unicode code points', () => {
  const chunks = chunkTranslationText('中'.repeat(450) + '\n\nSecond paragraph.');
  assert.ok(chunks.every(value => Buffer.byteLength(value) <= 500));
  assert.equal(chunks.slice(0, -1).join(''), '中'.repeat(450));
  assert.equal(chunks.at(-1), 'Second paragraph.');
  assert.equal(chunkTranslationText('🙂'.repeat(300)).join(''), '🙂'.repeat(300));
});

test('company, room and scientific glossary terms must survive exactly', () => {
  const protectedText = protectNarrationTerms(source.narration);
  assert.equal(protectedText.restore(protectedText.text), source.narration);
  assert.throws(() => protectedText.restore('missing protected tokens'), /protected term/);
  assert.throws(() => protectedText.restore(protectedText.text + ' ZXQ0QXZ'), /protected term/);
});

test('external endpoints cannot be enabled without commercial suitability being established', () => {
  assert.throws(() => createNarrationTranslator({ provider: 'google' }), /External.*disabled/);
  assert.throws(() => createNarrationTranslator({ provider: 'mymemory' }), /External.*disabled/);
});

test('one original source produces seven tracks, preserves English, and persists an exact-text cache', () => temporary(async cacheDir => {
  let calls = 0;
  const backend = { translate: async (text, target) => { calls++; return `${target} ${text}`; } };
  const first = createNarrationTranslator({ cacheDir, backend });
  const tracks = await first.translate(source);
  assert.deepEqual(Object.keys(tracks), ['en-US', 'es-US', 'fr-FR', 'ar', 'zh-CN', 'ja-JP', 'pt-BR']);
  assert.deepEqual(tracks['en-US'], source);
  assert.equal(calls, 12);
  assert.equal(tracks['es-US'].title, 'C-3');
  for (const track of Object.values(tracks)) assert.ok(track.narration.includes('Connect Labs') && track.narration.includes('PCR') && track.narration.includes('C-3'));
  first.close();
  const second = createNarrationTranslator({ cacheDir, backend });
  await second.translate(source);
  assert.equal(calls, 12);
  assert.equal(second.status().hits, 12);
  second.close();
}));

test('source hash validation rejects changed English and does not reuse stale supplied translations', () => temporary(async cacheDir => {
  let calls = 0;
  const translator = createNarrationTranslator({ cacheDir, backend: { translate: async (text, target) => { calls++; return `${target} ${text}`; } } });
  const previous = await translator.translate(source);
  const changed = { ...source, narration: 'A changed script for Connect Labs.' };
  await assert.rejects(translator.translate(changed, { sourceHash: translationSourceHash(source) }), /source version changed/);
  const tracks = await translator.translate(changed, { existing: { sourceHash: translationSourceHash(source), glossaryHash: translator.status().glossaryHash, modelRevision: LOCAL_TRANSLATION_MODEL.revision, tracks: previous } });
  assert.ok(tracks['es-US'].narration.includes('changed script'));
  assert.equal(calls, 18);
  translator.close();
}));

test('local retries are bounded, concurrent requests serialize, cancellation stops queued work', () => temporary(async cacheDir => {
  let attempts = 0, active = 0, maximum = 0;
  const translator = createNarrationTranslator({ cacheDir, backend: { translate: async (text, target) => {
    attempts++; active++; maximum = Math.max(maximum, active);
    await new Promise(resolve => setTimeout(resolve, 2)); active--;
    if (attempts === 1) throw new Error('Recoverable local model failure');
    return `${target} ${text}`;
  } } });
  await Promise.all([translator.translate(source), translator.translate(source)]);
  assert.equal(maximum, 1); assert.equal(attempts, 13);
  const controller = new AbortController(); controller.abort();
  await assert.rejects(translator.translate(source, { signal: controller.signal }), error => error.name === 'AbortError');
  translator.close();
}));

test('administrator-reviewed fallback requires all six translations and matching source provenance', () => temporary(async cacheDir => {
  const reviewed = createNarrationTranslator({ provider: 'reviewed', cacheDir });
  await assert.rejects(reviewed.translate(source), /Administrator-reviewed/);
  const tracks = Object.fromEntries(['es-US', 'fr-FR', 'ar', 'zh-CN', 'ja-JP', 'pt-BR'].map(locale => [locale, { ...source, narration: `${locale} ${source.narration}` }]));
  const provenance = { sourceHash: translationSourceHash(source), reviewedBy: 'existing administrator', reviewedAt: '2026-11-27T00:00:00Z' };
  const droppingTerms = { ...tracks, 'es-US': { ...tracks['es-US'], narration: 'A review that silently drops all protected terminology.' } };
  await assert.rejects(reviewed.translate(source, { reviewedTranslations: { ...provenance, tracks: droppingTerms } }), /Reviewed translation did not preserve protected terminology/);
  const result = await reviewed.translate(source, { reviewedTranslations: { sourceHash: translationSourceHash(source), reviewedBy: 'existing administrator', reviewedAt: '2026-11-27T00:00:00Z', tracks } });
  assert.deepEqual(result['en-US'], source);
  assert.equal(Object.keys(result).length, 7);
  reviewed.close();
}));

test('per-job scientific glossary is protected exactly and invalidates reuse under a different glossary', () => temporary(async cacheDir => {
  const text = 'Please inspect the Quantum Resonance Spectrometer in C-3.';
  const translator = createNarrationTranslator({ cacheDir, backend: { translate: async (text, target) => `${target} ${text}` } });
  const before = translator.status().glossaryHash;
  const tracks = await translator.translate({ ...source, narration: text }, { glossary: ['Quantum Resonance Spectrometer'] });
  assert.notEqual(translator.status().glossaryHash, before);
  for (const track of Object.values(tracks)) assert.ok(track.narration.includes('Quantum Resonance Spectrometer'));
  assert.equal(tracks.ar.translationReview.glossaryHash, translator.status().glossaryHash);
  await assert.rejects(translator.translate(source, { glossary: [''] }), /Glossary must/);
  translator.close();
}));

test('exact existing C-3 English reuses authored scripts without representing them as approved or invoking a model', () => temporary(async cacheDir => {
  const catalog = await loadAuthoredNarrationCatalog();
  const cafe = catalog.stops.find(stop => stop.id === 'connect-labs-cafe');
  const source = { title: 'C-3', description: 'Connect labs cafe', audioDescription: 'Connect labs cafe', narration: cafe.scripts['en-US'] };
  const translator = createNarrationTranslator({ cacheDir, backend: { translate: async () => { throw new Error('A model should not be invoked for exact authored content.'); } } });
  const tracks = await translator.translate(source);
  assert.equal(translator.status().generated, 0);
  assert.equal(translator.status().authoredHits, 18);
  assert.deepEqual(tracks['en-US'], source);
  assert.equal(tracks['ja-JP'].narration, cafe.scripts['ja-JP']);
  assert.ok(tracks.ar.narration.includes('Connect Labs'));
  assert.ok(tracks.ar.narration.includes('مقهى'));
  assert.equal(tracks.ar.translationReview.status, 'review-required');
  assert.equal(tracks.ar.translationReview.fieldSources.narration.provider, 'existing-authored-draft');
  translator.close();
  let modelCalls = 0;
  const strict = createNarrationTranslator({ cacheDir, backend: { translate: async (text, target) => { modelCalls++; return `${target} ${text}`; } } });
  const protectedTracks = await strict.translate(source, { glossary: ['community'] });
  assert.ok(modelCalls > 0, 'authored scripts that translate a newly protected scientific term must fall back to protected local generation');
  for (const track of Object.values(protectedTracks)) assert.ok(track.narration.includes('community'));
  assert.equal(protectedTracks.ar.translationReview.fieldSources.narration.provider, 'local-m2m100');
  strict.close();
}));
