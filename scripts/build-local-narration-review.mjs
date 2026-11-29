import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";

const directory = path.resolve("artifacts/guided-tour-local-narration/samples");
const qa = JSON.parse(
  await readFile(path.join(directory, "../c3-audio-qa.json"), "utf8"),
);
if (qa.generatedRecordings !== 14 || !qa.completedAt || qa.error)
  throw new Error(
    "Complete all fourteen local C-3 sample recordings before building the review page.",
  );
const labels = {
  "en-US": "English",
  "es-US": "Spanish",
  "fr-FR": "French",
  ar: "Arabic",
  "zh-CN": "Chinese",
  "ja-JP": "Japanese",
  "pt-BR": "Portuguese",
};
const data = {};
for (const language of Object.keys(labels)) {
  data[language] = {};
  for (const voice of ["female", "male"]) {
    const record = JSON.parse(
      await readFile(path.join(directory, language, `${voice}.json`), "utf8"),
    );
    data[language][voice] = {
      narration: record.narration,
      captions: record.captions,
      durationMs: record.durationMs,
      bytes: qa.recordings.find(
        (item) => item.language === language && item.voice === voice,
      ).bytes,
      licenseStatus: record.license.status,
    };
  }
}
const serialized = JSON.stringify(data).replaceAll("<", "\\u003c");
const html = `<!doctype html>
<html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>C-3 local narration review</title>
<style>
body{font-family:system-ui,sans-serif;background:#101921;color:#eff6fa;max-width:760px;margin:auto;padding:24px;line-height:1.55}h1{font-size:1.65rem}label{display:inline-grid;gap:5px;margin:8px 16px 18px 0}select{font:inherit;padding:9px 16px;border-radius:8px;border:1px solid #81919c;background:#1d2b37;color:inherit}audio{width:100%;margin-top:12px}#caption{min-height:5em;border:1px solid #536777;padding:16px;border-radius:12px;background:#1c2b37}#script{white-space:pre-wrap}a{color:#92d8ff;margin-right:16px}.notice{background:#332b17;padding:12px;border-radius:8px}small{color:#c5d3dc}button{font:inherit}
</style>
<h1>C-3 local narration samples</h1>
<p class="notice">Synthetic draft narration. Translation, naturalness and commercial voice-use review remain pending. This page approves or publishes nothing.</p>
<p>Fourteen actual Chatterbox recordings, seven languages and two voice profiles. This page uses one audio player and loads only the selected MP3.</p>
<label>Language<select id="language">${Object.entries(labels)
  .map(([code, label]) => `<option value="${code}">${label}</option>`)
  .join("")}</select></label>
<label>Voice<select id="voice"><option value="female">Female</option><option value="male">Male</option></select></label>
<audio id="audio" controls preload="metadata"></audio>
<p id="caption" aria-live="off" dir="auto">Select Play to review synchronized captions.</p>
<p><small id="details"></small></p>
<p><a id="mp3" download>MP3 recording</a><a id="vtt" download>WebVTT captions</a><a id="json" download>Metadata and provenance</a></p>
<h2>Script</h2><p id="script" dir="auto"></p>
<p><small>Captions use measured sentence/chunk PCM boundaries and verified gapless MP3 decoding. They are not forced-aligned word timings. No translation or speech service is contacted by this page.</small></p>
<script>
const records=${serialized};
const language=document.querySelector('#language'),voice=document.querySelector('#voice'),audio=document.querySelector('#audio'),caption=document.querySelector('#caption');
let selected;
function choose(){
 audio.pause();selected=records[language.value][voice.value];
 const base=language.value+'/'+voice.value;
 audio.src=base+'.mp3';audio.load();
 document.querySelector('#script').textContent=selected.narration;
 document.querySelector('#details').textContent=(selected.durationMs/1000).toFixed(2)+' s · '+Math.round(selected.bytes/1000)+' kB · '+selected.captions.length+' caption cues · Voice rights: '+selected.licenseStatus;
 for(const kind of ['mp3','vtt','json'])document.querySelector('#'+kind).href=base+'.'+kind;
 caption.textContent='Select Play to review synchronized captions.';
}
audio.addEventListener('timeupdate',()=>{const cue=selected.captions.find(item=>item.startMs<=audio.currentTime*1000&&audio.currentTime*1000<item.endMs);caption.textContent=cue?.text||'';});
language.addEventListener('change',choose);voice.addEventListener('change',choose);choose();
</script></html>`;
await writeFile(path.join(directory, "index.html"), html);
console.log(path.join(directory, "index.html"));
