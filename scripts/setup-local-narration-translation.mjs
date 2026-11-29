#!/usr/bin/env node
/** Explicit setup only. Runtime translator uses local_files_only and no network. */
import { spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { LOCAL_TRANSLATION_MODEL } from './lib/spatial-narration-translation.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
if (args.includes('--help')) {
  console.log('Usage: node scripts/setup-local-narration-translation.mjs --download-model [--python /path/to/pytorch/python]\nDownloads pinned MIT M2M100 weights and SentencePiece into .cache/narration-translation. No paid API. Existing speech environments are unchanged.');
  process.exit(0);
}
if (!args.includes('--download-model')) throw new Error('Explicit --download-model is required for model/dependency network access.');
const python = args.includes('--python') ? args[args.indexOf('--python') + 1] : path.join(root, '.cache/preview-speech/venv/bin/python');
const cache = path.join(root, '.cache/narration-translation');
await mkdir(cache, { recursive: true });
function run(command, argv) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, argv, { cwd: root, stdio: 'inherit', shell: false });
    child.on('error', reject);
    child.on('exit', code => code === 0 ? resolve() : reject(new Error(`Local translation setup exited ${code}.`)));
  });
}
await run(python, ['-m', 'pip', 'install', '--no-deps', '--target', path.join(cache, 'deps'), 'sentencepiece==0.2.1']);
await run(python, ['-c', `
import pathlib,json,hashlib
from huggingface_hub import snapshot_download
p=pathlib.Path(${JSON.stringify(path.join(cache, 'model'))})
snapshot_download(${JSON.stringify(LOCAL_TRANSLATION_MODEL.model)},revision=${JSON.stringify(LOCAL_TRANSLATION_MODEL.revision)},local_dir=str(p),allow_patterns=['README.md','config.json','generation_config.json','pytorch_model.bin','sentencepiece.bpe.model','special_tokens_map.json','tokenizer_config.json','vocab.json'],max_workers=2)
files={}
for item in p.iterdir():
 if item.is_file() and item.name!='connectlabs-model.json':
  digest=hashlib.sha256()
  with item.open('rb') as f:
   for chunk in iter(lambda:f.read(8*1024*1024),b''): digest.update(chunk)
  files[item.name]={'bytes':item.stat().st_size,'sha256':digest.hexdigest()}
(p/'connectlabs-model.json').write_text(json.dumps({'model':${JSON.stringify(LOCAL_TRANSLATION_MODEL.model)},'revision':${JSON.stringify(LOCAL_TRANSLATION_MODEL.revision)},'license':'mit','files':files},indent=2))
`]);
await writeFile(path.join(cache, 'config.json'), JSON.stringify({ provider: 'local-m2m100', python, modelDir: path.join(cache, 'model'), revision: LOCAL_TRANSLATION_MODEL.revision, externalEndpointsEnabled: false }, null, 2), { mode: 0o600 });
console.log('Pinned local translation setup complete. Runtime performs offline inference; generated translations require administrator review.');
