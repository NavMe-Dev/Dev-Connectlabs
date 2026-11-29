import { Fragment, useEffect, useRef, useState, type ReactNode } from "react";
import { t } from "../i18n";
import { createExperienceSession } from "../lib/experience-session";
import { ExperienceSessionContext } from "../lib/experience-session-context";
import { resetExperienceVisitSession } from "../lib/space-visit";
import { VIEWER_ACTIVITY_EVENT } from "../lib/kiosk-mode";
import { ReceptionBackdrop } from "./ReceptionBackdrop";

export function PublicExperienceSession({ children }: { children: ReactNode }) {
  const [sessionId, setSessionId] = useState(() => crypto.randomUUID());
  const [expired, setExpired] = useState(false);
  const manager = useRef<ReturnType<typeof createExperienceSession> | null>(
    null,
  );
  useEffect(() => {
    resetExperienceVisitSession();
    console.info("connectlabs.experience", { event: "session-started" });
    const devIdleMs = Number(import.meta.env.VITE_EXPERIENCE_IDLE_MS);
    const session = createExperienceSession({
      timeoutMs:
        import.meta.env.DEV && Number.isFinite(devIdleMs) && devIdleMs >= 1_000
          ? devIdleMs
          : undefined,
      onExpire: () => {
        console.info("connectlabs.experience", { event: "session-expired" });
        window.speechSynthesis?.cancel();
        resetExperienceVisitSession();
        console.info("connectlabs.experience", {
          event: "temporary-state-invalidated",
        });
        setExpired(true);
      },
      onRenew: () => {
        resetExperienceVisitSession();
        setSessionId(crypto.randomUUID());
        setExpired(false);
        console.info("connectlabs.experience", { event: "session-renewed" });
      },
    });
    manager.current = session;
    let lastHighFrequency = 0;
    let lastGesture = 0;
    let suppressGestureUntil = 0;
    const activity = (event: Event) => {
      if (!event.isTrusted && event.type !== VIEWER_ACTIVITY_EVENT) return;
      if (session.expired && event.type === VIEWER_ACTIVITY_EVENT) return;
      const current = Date.now();
      if (current < suppressGestureUntil) {
        if (event.cancelable) event.preventDefault();
        event.stopImmediatePropagation();
        return;
      }
      // Layout changes also emit scroll events. Only a recent visitor gesture
      // makes scrolling evidence of activity.
      if (event.type === "scroll" && current - lastGesture > 1_000) return;
      if (
        ["pointerdown", "touchstart", "keydown", "wheel"].includes(event.type)
      )
        lastGesture = current;
      if (["scroll", "wheel", VIEWER_ACTIVITY_EVENT].includes(event.type)) {
        if (!session.expired && current - lastHighFrequency < 500) return;
        lastHighFrequency = current;
      }
      if (session.activity()) {
        // An event aimed at an expired button must never run on the old tree.
        if (["pointerdown", "touchstart", "keydown"].includes(event.type))
          suppressGestureUntil = current + 750;
        if (event.cancelable) event.preventDefault();
        event.stopImmediatePropagation();
      }
    };
    const visible = () => {
      if (!document.hidden) session.check();
    };
    const events = [
      "pointerdown",
      "touchstart",
      "click",
      "keydown",
      "input",
      "wheel",
      "scroll",
      VIEWER_ACTIVITY_EVENT,
    ];
    for (const event of events)
      window.addEventListener(event, activity, {
        capture: true,
        passive: false,
      });
    document.addEventListener("visibilitychange", visible);
    window.addEventListener("focus", visible);
    window.addEventListener("pageshow", visible);
    return () => {
      session.dispose();
      manager.current = null;
      for (const event of events)
        window.removeEventListener(event, activity, true);
      document.removeEventListener("visibilitychange", visible);
      window.removeEventListener("focus", visible);
      window.removeEventListener("pageshow", visible);
    };
  }, []);
  const setProtected = useRef((source: string, active: boolean, token = "") => {
    manager.current?.setProtected(source, active, token);
  });
  return (
    <ExperienceSessionContext.Provider value={setProtected.current}>
      {expired ? (
        <div className="experience-bootstrap">
          <ReceptionBackdrop />
          <span className="sr-only" role="status">
            {t("Loading experience…")}
          </span>
        </div>
      ) : (
        <Fragment key={sessionId}>{children}</Fragment>
      )}
    </ExperienceSessionContext.Provider>
  );
}
