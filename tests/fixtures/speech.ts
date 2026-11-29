import type { Page } from "@playwright/test";

/** Tests must not depend on which system voices are installed on the runner. */
export async function mockConversationalVoices(page: Page) {
  await page.evaluate(() => {
    Object.defineProperty(window, "SpeechSynthesisUtterance", {
      configurable: true,
      value: class extends EventTarget {
        text: string;
        lang = "";
        rate = 1;
        volume = 1;
        voice: SpeechSynthesisVoice | null = null;
        onstart: ((event: Event) => void) | null = null;
        onend: ((event: Event) => void) | null = null;
        onerror: ((event: Event) => void) | null = null;
        constructor(text: string) {
          super();
          this.text = text;
        }
      },
    });
    window.speechSynthesis.getVoices = () => [
      {
        name: "Samantha",
        voiceURI: "samantha",
        lang: "en-US",
        localService: true,
        default: false,
      },
      {
        name: "Daniel",
        voiceURI: "daniel",
        lang: "en-GB",
        localService: true,
        default: false,
      },
    ];
    window.speechSynthesis.dispatchEvent(new Event("voiceschanged"));
  });
}
