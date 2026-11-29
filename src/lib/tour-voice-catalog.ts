import type { TourLanguage } from "./narrated-tour";

export type TourVoiceProfile = "female" | "male";
export type TourVoiceChoice = {
  profile: TourVoiceProfile;
  voice: SpeechSynthesisVoice | undefined;
};
export type TourNarrationChoice = TourVoiceChoice & {
  source: "device" | "studio";
};

const normalized = (value: string) =>
  value
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replaceAll("_", "-");

// Web Speech exposes no gender or quality metadata. Only known conversational
// voice names or provider IDs are eligible; localized display names may differ
// from their underlying IDs (macOS Majed, for example, uses an ID ending Maged).
// An unknown default must not reintroduce effects or invent a gender.
const names: Record<string, Record<TourVoiceProfile, string[]>> = {
  en: {
    female: [
      "samantha",
      "ava",
      "allison",
      "nicky",
      "aria",
      "jenny",
      "zira",
      "sonia",
      "susan",
      "karen",
      "moira",
      "tessa",
      "google uk english female",
    ],
    male: [
      "daniel",
      "alex",
      "guy",
      "ryan",
      "christopher",
      "eric",
      "david",
      "mark",
      "oliver",
      "tom",
      "nathan",
      "lee",
      "rishi",
      "google uk english male",
    ],
  },
  es: {
    female: [
      "monica",
      "paulina",
      "angelica",
      "marisol",
      "elvira",
      "dalia",
      "sabina",
      "helena",
      "laura",
    ],
    male: ["jorge", "diego", "juan", "carlos", "pablo", "raul", "alvaro"],
  },
  fr: {
    female: [
      "audrey",
      "aurelie",
      "amelie",
      "marie",
      "chantal",
      "eloise",
      "denise",
      "julie",
      "hortense",
      "sylvie",
    ],
    male: ["thomas", "nicolas", "mathieu", "claude", "henri", "paul"],
  },
  ar: {
    female: ["laila", "zeina", "salma", "hoda", "amira", "fatima", "zariyah"],
    male: ["majed", "maged", "tarik", "hamed", "naayf", "bassel", "moaz"],
  },
  zh: {
    female: [
      "tingting",
      "ting-ting",
      "sinji",
      "meijia",
      "xiaoxiao",
      "huihui",
      "yaoyao",
      "xiaoyi",
      "xiaoxuan",
    ],
    male: ["yunxi", "yunyang", "kangkang", "yunjian"],
  },
  ja: {
    female: ["kyoko", "haruka", "ayumi", "nanami"],
    male: ["otoya", "ichiro", "keita", "naoki"],
  },
  pt: {
    female: [
      "luciana",
      "joana",
      "catarina",
      "fernanda",
      "raquel",
      "francisca",
      "maria",
    ],
    male: ["felipe", "joaquim", "antonio", "duarte", "bruno"],
  },
};

const effects =
  /\b(albert|bad news|bahh|bells|boing|bubbles|cellos|deranged|fred|good news|hysterical|jester|junior|kathy|organ|pipe organ|ralph|robot|superstar|trinoids|whisper|wobble|zarvox)\b/i;

function candidates(
  voices: SpeechSynthesisVoice[],
  language: TourLanguage,
  profile: TourVoiceProfile,
) {
  const desired = normalized(language);
  const base = desired.split("-")[0];
  const preferredNames = names[base]?.[profile] ?? [];
  return voices
    .flatMap((voice) => {
      if (
        normalized(voice.lang).split("-")[0] !== base ||
        effects.test(`${voice.name} ${voice.voiceURI}`)
      )
        return [];
      const identifiers = [normalized(voice.name), normalized(voice.voiceURI)];
      const index = preferredNames.findIndex((candidate) =>
        identifiers.some((identifier) =>
          new RegExp(`(^|[^a-z])${candidate}([^a-z]|$)`).test(identifier),
        ),
      );
      if (index < 0) return [];
      const premium = /natural|enhanced|premium|neural/i.test(
        `${voice.name} ${voice.voiceURI}`,
      );
      // Samantha and Daniel are the requested English defaults. Prefer their
      // enhanced variants, then curated alternatives available on other devices.
      const score =
        (preferredNames.length - index) * 20 +
        (premium ? 10 : 0) +
        (normalized(voice.lang) === desired ? 3 : 0) +
        (voice.localService ? 1 : 0);
      return [{ voice, score }];
    })
    .sort((a, b) => b.score - a.score);
}

export function getTourVoiceChoices(
  voices: SpeechSynthesisVoice[],
  language: TourLanguage,
): TourVoiceChoice[] {
  return (["female", "male"] as const).map((profile) => ({
    profile,
    voice: candidates(voices, language, profile)[0]?.voice,
  }));
}

export function resolveTourVoiceProfile(
  voices: SpeechSynthesisVoice[],
  language: TourLanguage,
  preference = "",
): TourVoiceProfile {
  if (preference === "female" || preference === "male") return preference;
  // Migrate a remembered voice URI to its profile, even if it is no longer the
  // highest ranked voice. Novelty and unknown voices never qualify.
  for (const profile of ["female", "male"] as const)
    if (
      candidates(voices, language, profile).some(
        ({ voice }) => voice.voiceURI === preference,
      )
    )
      return profile;
  const choices = getTourVoiceChoices(voices, language);
  return choices[0].voice || !choices[1].voice ? "female" : "male";
}

/** Use the requested English female voice without removing multilingual studio fallback. */
export function getTourNarrationChoices(
  voices: SpeechSynthesisVoice[],
  language: TourLanguage,
  studioAvailable: boolean,
): TourNarrationChoice[] {
  return getTourVoiceChoices(voices, language).map((choice) => {
    const samantha =
      language === "en-US" &&
      choice.profile === "female" &&
      choice.voice &&
      /\bsamantha\b/i.test(`${choice.voice.name} ${choice.voice.voiceURI}`);
    const source = studioAvailable && !samantha ? "studio" : "device";
    return {
      ...choice,
      source,
      voice: source === "device" ? choice.voice : undefined,
    };
  });
}

export function resolveTourNarrationChoice(
  voices: SpeechSynthesisVoice[],
  language: TourLanguage,
  preference: string,
  studioAvailable: boolean,
): TourNarrationChoice {
  const profile = resolveTourVoiceProfile(
    voices,
    language,
    preference || (studioAvailable ? "female" : ""),
  );
  return getTourNarrationChoices(voices, language, studioAvailable).find(
    (choice) => choice.profile === profile,
  )!;
}
