import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Square, Volume2 } from "lucide-react";
import type { TourLanguage } from "../lib/narrated-tour";
import {
  getTourNarrationChoices,
  resolveTourNarrationChoice,
} from "../lib/tour-voice-catalog";
import {
  readTourVoicePreference,
  writeTourVoicePreference,
  TOUR_VOICE_PREFERENCE_EVENT,
} from "../lib/tour-voice-preferences";
import "./TourVoiceSettings.css";
import {
  synthesizePreviewSpeech,
  usePreviewSpeechAvailability,
} from "../lib/preview-tour-speech";

const stopSampleEvent = "connectlabs:stop-tour-voice-samples";

export function stopTourVoiceSamples() {
  window.dispatchEvent(new Event(stopSampleEvent));
}

const copy: Record<
  TourLanguage,
  {
    label: string;
    female: string;
    male: string;
    notInstalled: string;
    studio: string;
    studioNote: string;
    deviceNote?: string;
    listen: string;
    stop: string;
    note: string;
    next: string;
    nextStop: string;
    unavailable: string;
    missing: string;
    failed: string;
  }
> = {
  "en-US": {
    label: "Narration voice",
    female: "Female",
    male: "Male",
    notInstalled: "not available on this device",
    studio: "Studio voice",
    studioNote:
      "This voice uses prepared audio cached on the local preview server. Voice changes apply at the next stop.",
    deviceNote:
      "This voice uses Samantha on your device. Voice changes apply at the next stop.",
    listen: "Listen to voice",
    stop: "Stop sample",
    note: "Only two natural-sounding voice options are shown. Your choice is saved for this language in this browser.",
    next: "Voice changes apply from the next sentence. Listen to a sample before starting the tour.",
    nextStop: "Voice changes apply at the next stop.",
    unavailable:
      "No suitable voice is available for this language yet. Try again after your device voices finish loading.",
    missing:
      "The selected voice is unavailable on this device. Choose the other voice to listen.",
    failed: "The voice sample could not play. Try another voice.",
  },
  "es-US": {
    label: "Voz de narración",
    female: "Femenina",
    male: "Masculina",
    notInstalled: "no disponible en este dispositivo",
    studio: "Voz de estudio",
    studioNote:
      "Esta voz utiliza audio preparado y guardado en el servidor de vista previa local. Los cambios se aplican en la siguiente parada.",
    listen: "Escuchar la voz",
    stop: "Detener muestra",
    note: "Solo se muestran dos opciones de voz natural. Su elección se guarda para este idioma en este navegador.",
    next: "Los cambios se aplican desde la siguiente frase. Escuche una muestra antes de iniciar la visita.",
    nextStop: "Los cambios de voz se aplican en la siguiente parada.",
    unavailable:
      "Aún no hay una voz adecuada para este idioma. Vuelva a intentarlo cuando se carguen las voces del dispositivo.",
    missing:
      "La voz seleccionada no está disponible en este dispositivo. Elija la otra voz para escuchar.",
    failed: "No se pudo reproducir la muestra. Pruebe otra voz.",
  },
  "fr-FR": {
    label: "Voix de narration",
    female: "Féminine",
    male: "Masculine",
    notInstalled: "indisponible sur cet appareil",
    studio: "Voix de studio",
    studioNote:
      "Cette voix utilise un audio préparé et mis en cache sur le serveur local. Le changement s’applique à l’étape suivante.",
    listen: "Écouter la voix",
    stop: "Arrêter l’extrait",
    note: "Seules deux options de voix naturelles sont proposées. Votre choix est enregistré pour cette langue dans ce navigateur.",
    next: "Le changement s’applique à la phrase suivante. Écoutez un extrait avant de commencer la visite.",
    nextStop: "Le changement de voix s’applique à l’étape suivante.",
    unavailable:
      "Aucune voix adaptée n’est encore disponible pour cette langue. Réessayez après le chargement des voix de l’appareil.",
    missing:
      "La voix sélectionnée est indisponible sur cet appareil. Choisissez l’autre voix pour écouter.",
    failed: "Impossible de lire l’extrait. Essayez une autre voix.",
  },
  ar: {
    label: "صوت السرد",
    female: "أنثوي",
    male: "ذكوري",
    notInstalled: "غير متاح على هذا الجهاز",
    studio: "صوت استوديو",
    studioNote:
      "يستخدم هذا الصوت تسجيلاً مُعدّاً ومحفوظاً على خادم المعاينة المحلي. يُطبّق تغيير الصوت في المحطة التالية.",
    listen: "استمع إلى الصوت",
    stop: "إيقاف العينة",
    note: "يظهر خياران فقط بصوت طبيعي. يُحفظ اختيارك لهذه اللغة في هذا المتصفح.",
    next: "يُطبّق تغيير الصوت بدءاً من الجملة التالية. استمع إلى عينة قبل بدء الجولة.",
    nextStop: "يُطبّق تغيير الصوت في المحطة التالية.",
    unavailable:
      "لا يتوفر صوت مناسب لهذه اللغة بعد. حاول مرة أخرى بعد تحميل أصوات الجهاز.",
    missing: "الصوت المحدد غير متاح على هذا الجهاز. اختر الصوت الآخر للاستماع.",
    failed: "تعذّر تشغيل العينة. جرّب صوتاً آخر.",
  },
  "zh-CN": {
    label: "旁白声音",
    female: "女声",
    male: "男声",
    notInstalled: "此设备不可用",
    studio: "专业语音",
    studioNote:
      "此声音使用预先生成并缓存在本地预览服务器上的音频。声音更改将在下一站生效。",
    listen: "试听声音",
    stop: "停止试听",
    note: "仅显示两种自然语音选项。您的选择将按语言保存在此浏览器中。",
    next: "声音更改将从下一句生效。开始导览前可以试听。",
    nextStop: "声音更改将在下一站生效。",
    unavailable: "此语言尚无合适的声音。请在设备声音加载完成后重试。",
    missing: "此设备无法使用所选声音。请选择另一种声音进行试听。",
    failed: "无法播放试听，请尝试其他声音。",
  },
  "ja-JP": {
    label: "ナレーションの声",
    female: "女性",
    male: "男性",
    notInstalled: "この端末では利用できません",
    studio: "スタジオ音声",
    studioNote:
      "ローカルのプレビューサーバーに準備・保存した音声を使用します。声の変更は次の見学地点から適用されます。",
    listen: "声を試聴",
    stop: "試聴を停止",
    note: "自然な声の選択肢を2つだけ表示します。選択は言語ごとにこのブラウザーに保存されます。",
    next: "声の変更は次の文から適用されます。ツアー開始前に試聴できます。",
    nextStop: "声の変更は次の見学地点から適用されます。",
    unavailable:
      "この言語に適した声はまだ利用できません。端末の音声が読み込まれた後に再試行してください。",
    missing:
      "選択した声はこの端末では利用できません。もう一方の声を選んでください。",
    failed: "試聴を再生できませんでした。別の声をお試しください。",
  },
  "pt-BR": {
    label: "Voz da narração",
    female: "Feminina",
    male: "Masculina",
    notInstalled: "indisponível neste dispositivo",
    studio: "Voz de estúdio",
    studioNote:
      "Esta voz usa áudio preparado e salvo no servidor local. A mudança de voz vale a partir da próxima parada.",
    listen: "Ouvir a voz",
    stop: "Parar amostra",
    note: "São exibidas apenas duas opções de voz natural. Sua escolha é salva para este idioma neste navegador.",
    next: "A mudança de voz vale a partir da próxima frase. Ouça uma amostra antes de iniciar o tour.",
    nextStop: "A mudança de voz vale a partir da próxima parada.",
    unavailable:
      "Ainda não há uma voz adequada para este idioma. Tente novamente após carregar as vozes do dispositivo.",
    missing:
      "A voz selecionada não está disponível neste dispositivo. Escolha a outra voz para ouvir.",
    failed: "Não foi possível reproduzir a amostra. Tente outra voz.",
  },
};

export function TourVoiceSettings({
  language,
  sampleText,
  allowSample = true,
  disabled = false,
  voiceChangesAfterStop = false,
}: {
  language: TourLanguage;
  sampleText: string;
  allowSample?: boolean;
  disabled?: boolean;
  voiceChangesAfterStop?: boolean;
}) {
  const synthesis = window.speechSynthesis;
  const localSpeechAvailable = usePreviewSpeechAvailability();
  const supported =
    localSpeechAvailable ||
    Boolean(synthesis && window.SpeechSynthesisUtterance);
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>(
    () => synthesis?.getVoices() ?? [],
  );
  const [preference, setPreference] = useState(() =>
    readTourVoicePreference(language),
  );
  const [sampling, setSampling] = useState(false);
  const [error, setError] = useState("");
  const sample = useRef<SpeechSynthesisUtterance | null>(null);
  const sampleAudio = useRef<HTMLAudioElement | null>(null);
  const sampleRequest = useRef<AbortController | null>(null);
  const ui = copy[language];
  const choices = getTourNarrationChoices(
    voices,
    language,
    localSpeechAvailable,
  );
  const selection = resolveTourNarrationChoice(
    voices,
    language,
    preference,
    localSpeechAvailable,
  );
  const chosen = selection.profile;
  const selectedVoice = selection.voice;
  const anyVoice =
    localSpeechAvailable || choices.some((choice) => choice.voice);

  function stopSample() {
    sampleRequest.current?.abort();
    sampleRequest.current = null;
    if (sampleAudio.current) {
      sampleAudio.current.onended = null;
      sampleAudio.current.onerror = null;
      sampleAudio.current.ontimeupdate = null;
      sampleAudio.current.pause();
      sampleAudio.current.removeAttribute("src");
      sampleAudio.current.load();
      sampleAudio.current = null;
    }
    if (sample.current) {
      sample.current.onend = null;
      sample.current.onerror = null;
      sample.current = null;
      synthesis?.cancel();
    }
    setSampling(false);
  }

  useEffect(() => {
    const refresh = () => setVoices(synthesis?.getVoices() ?? []);
    refresh();
    synthesis?.addEventListener("voiceschanged", refresh);
    window.addEventListener("focus", refresh);
    return () => {
      synthesis?.removeEventListener("voiceschanged", refresh);
      window.removeEventListener("focus", refresh);
    };
  }, [synthesis]);

  useEffect(() => {
    const refresh = () => setPreference(readTourVoicePreference(language));
    refresh();
    window.addEventListener(TOUR_VOICE_PREFERENCE_EVENT, refresh);
    window.addEventListener("storage", refresh);
    return () => {
      window.removeEventListener(TOUR_VOICE_PREFERENCE_EVENT, refresh);
      window.removeEventListener("storage", refresh);
    };
  }, [language]);

  useLayoutEffect(() => {
    stopSample();
    setError("");
    // Stop only a sample owned by this component; tour speech has its own lifecycle.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [language, allowSample, sampleText]);

  useEffect(() => {
    const stop = () => stopSample();
    const hidden = () => {
      if (document.hidden) stop();
    };
    window.addEventListener(stopSampleEvent, stop);
    document.addEventListener("visibilitychange", hidden);
    return () => {
      window.removeEventListener(stopSampleEvent, stop);
      document.removeEventListener("visibilitychange", hidden);
    };
    // The speech engine and ownership ref are stable for this component.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [synthesis]);

  useEffect(
    () => () => {
      if (sample.current) {
        sample.current.onend = null;
        sample.current.onerror = null;
        sample.current = null;
        synthesis?.cancel();
      }
      sampleRequest.current?.abort();
      if (sampleAudio.current) {
        sampleAudio.current.onended = null;
        sampleAudio.current.onerror = null;
        sampleAudio.current.ontimeupdate = null;
        sampleAudio.current.pause();
        sampleAudio.current.removeAttribute("src");
        sampleAudio.current.load();
        sampleAudio.current = null;
      }
    },
    [synthesis],
  );

  async function listen() {
    if (!supported || !allowSample || !sampleText.trim()) return;
    stopTourVoiceSamples();
    setError("");
    if (selection.source === "studio") {
      const request = new AbortController();
      sampleRequest.current = request;
      setSampling(true);
      try {
        const asset = await synthesizePreviewSpeech(
          sampleText.trim(),
          language,
          chosen,
          request.signal,
        );
        if (sampleRequest.current !== request) return;
        const audio = new Audio(asset.url);
        sampleAudio.current = audio;
        const finish = () => {
          if (sampleAudio.current !== audio) return;
          audio.onended = null;
          audio.onerror = null;
          audio.ontimeupdate = null;
          sampleAudio.current = null;
          sampleRequest.current = null;
          setSampling(false);
        };
        audio.onended = finish;
        audio.onerror = () => {
          if (sampleAudio.current !== audio) return;
          finish();
          setError(ui.failed);
        };
        audio.ontimeupdate = () => {
          if (audio.currentTime >= 10) {
            audio.pause();
            finish();
          }
        };
        await audio.play();
      } catch {
        if (request.signal.aborted) return;
        sampleAudio.current = null;
        sampleRequest.current = null;
        setSampling(false);
        setError(ui.failed);
      }
      return;
    }
    const utterance = new SpeechSynthesisUtterance(
      sampleText.trim().slice(0, 240),
    );
    utterance.lang = language;
    utterance.rate = 0.94;
    const voice = selectedVoice;
    if (!voice) {
      setError(ui.missing);
      return;
    }
    utterance.voice = voice;
    sample.current = utterance;
    setSampling(true);
    utterance.onend = () => {
      if (sample.current !== utterance) return;
      sample.current = null;
      setSampling(false);
    };
    utterance.onerror = () => {
      if (sample.current !== utterance) return;
      sample.current = null;
      setSampling(false);
      setError(ui.failed);
    };
    try {
      synthesis.speak(utterance);
    } catch {
      sample.current = null;
      setSampling(false);
      setError(ui.failed);
    }
  }

  if (!supported) return null;
  return (
    <div className="tour-voice-settings">
      <label>
        {ui.label}
        <select
          value={chosen}
          disabled={disabled}
          onChange={(event) => {
            stopSample();
            setError("");
            setPreference(event.target.value);
            writeTourVoicePreference(language, event.target.value);
          }}
        >
          {choices.map(({ profile, voice, source }) => (
            <option
              value={profile}
              key={profile}
              disabled={!voice && !localSpeechAvailable}
            >
              {profile === "female" ? ui.female : ui.male} —{" "}
              {source === "studio" ? ui.studio : voice?.name || ui.notInstalled}
            </option>
          ))}
        </select>
      </label>
      {allowSample && (
        <button
          type="button"
          className="button secondary"
          disabled={
            disabled ||
            !sampleText.trim() ||
            (!selectedVoice && !localSpeechAvailable)
          }
          onClick={sampling ? stopSample : listen}
        >
          {sampling ? <Square size={15} /> : <Volume2 size={16} />}
          {sampling ? ui.stop : ui.listen}
        </button>
      )}
      <p className="tour-voice-note">
        {ui.note}
        {!allowSample && selectedVoice && !localSpeechAvailable
          ? ` ${voiceChangesAfterStop ? ui.nextStop : ui.next}`
          : ""}
      </p>
      {selectedVoice && localSpeechAvailable && ui.deviceNote && (
        <p className="tour-voice-note">{ui.deviceNote}</p>
      )}
      {!selectedVoice && localSpeechAvailable && (
        <p className="tour-voice-note">{ui.studioNote}</p>
      )}
      {!anyVoice && <p className="tour-voice-note">{ui.unavailable}</p>}
      {!selectedVoice && !localSpeechAvailable && anyVoice && (
        <p className="tour-voice-note">{ui.missing}</p>
      )}
      {error && (
        <p className="tour-voice-error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
