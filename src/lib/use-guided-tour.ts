import { useEffect, useRef, useState } from "react";

export type GuidedTourNavigationContext = { isCurrent: () => boolean };

export function useGuidedTour(
  navigate: (
    id: string,
    context: GuidedTourNavigationContext,
  ) => Promise<boolean>,
  reducedMotion: boolean,
) {
  const [stops, setStops] = useState<string[]>([]);
  const [index, setIndex] = useState(-1);
  const [completed, setCompleted] = useState(false);
  const [failed, setFailed] = useState(false);
  const [phase, setPhase] = useState<
    "stopped" | "moving" | "playing" | "paused"
  >("stopped");
  const run = useRef(0);
  const arrived = useRef(false);
  const navigateRef = useRef(navigate);
  navigateRef.current = navigate;
  const phaseRef = useRef(phase);
  phaseRef.current = phase;
  function pause() {
    run.current++;
    phaseRef.current = "paused";
    setPhase("paused");
  }
  function stop() {
    run.current++;
    arrived.current = false;
    phaseRef.current = "stopped";
    setPhase("stopped");
    setCompleted(false);
    setFailed(false);
  }
  async function visit(next: number, autoplay = false) {
    if (!stops[next]) return;
    const token = ++run.current;
    arrived.current = false;
    phaseRef.current = "moving";
    setCompleted(false);
    setFailed(false);
    setPhase("moving");
    setIndex(next);
    const success = await navigateRef
      .current(stops[next], { isCurrent: () => run.current === token })
      .catch(() => false);
    if (run.current !== token) return;
    arrived.current = success;
    setFailed(!success);
    const nextPhase =
      success && autoplay && !reducedMotion ? "playing" : "paused";
    phaseRef.current = nextPhase;
    setPhase(nextPhase);
  }
  useEffect(() => {
    if (reducedMotion && (phase === "playing" || phase === "moving")) pause();
  }, [reducedMotion]);
  useEffect(() => {
    if (phase !== "playing" || reducedMotion) return;
    const token = run.current;
    const timer = window.setTimeout(() => {
      if (run.current !== token) return;
      if (index + 1 < stops.length) void visit(index + 1, true);
      else {
        stop();
        setCompleted(true);
      }
    }, 8000);
    return () => clearTimeout(timer);
  }, [phase, index, stops, reducedMotion]);
  useEffect(() => {
    const visibility = () => {
      if (document.hidden && phaseRef.current !== "stopped") pause();
    };
    document.addEventListener("visibilitychange", visibility);
    return () => {
      run.current++;
      document.removeEventListener("visibilitychange", visibility);
    };
  }, []);
  return {
    stops,
    index,
    phase,
    completed,
    failed,
    visit,
    pause,
    stop,
    replace: (next: string[]) => {
      stop();
      setStops([...new Set(next)]);
      setIndex(-1);
    },
    start: () => visit(0, true),
    resume: () => {
      if (reducedMotion || index < 0) return;
      // An interrupted native route may have reached only an intermediate scan
      // point. Resume must finish that destination before starting its dwell.
      if (!arrived.current) return visit(index, true);
      phaseRef.current = "playing";
      setPhase("playing");
    },
    add: (id: string) => {
      stop();
      setStops((current) =>
        current.includes(id) ? current : [...current, id],
      );
      setIndex(-1);
    },
    remove: (id: string) => {
      stop();
      setStops((current) => current.filter((stop) => stop !== id));
      setIndex(-1);
    },
    reorder: (id: string, direction: -1 | 1) => {
      stop();
      setIndex(-1);
      setStops((current) => {
        const next = [...current];
        const from = next.indexOf(id);
        const to = from + direction;
        if (from < 0 || to < 0 || to >= next.length) return current;
        [next[from], next[to]] = [next[to], next[from]];
        return next;
      });
    },
  };
}
