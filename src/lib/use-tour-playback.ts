import { useEffect, useRef, useSyncExternalStore } from "react";
import {
  createTourPlayback,
  type TourLookAroundContext,
  type TourPlaybackOptions,
} from "./tour-playback";

export type {
  TourLookAroundContext,
  TourNavigationContext,
  TourTravelProgress,
  TourPlaybackPhase,
} from "./tour-playback";

export function useTourPlayback(options: TourPlaybackOptions) {
  const navigateRef = useRef(options.navigate);
  const durationRef = useRef(options.durationFor);
  const lookAroundRef = useRef(options.lookAround);
  navigateRef.current = options.navigate;
  durationRef.current = options.durationFor;
  lookAroundRef.current = options.lookAround;
  const controllerRef = useRef<ReturnType<typeof createTourPlayback> | null>(
    null,
  );
  if (!controllerRef.current)
    controllerRef.current = createTourPlayback({
      ...options,
      navigate: (id, context) => navigateRef.current(id, context),
      durationFor: (id) => durationRef.current(id),
      get lookAround() {
        const callback = lookAroundRef.current;
        return callback
          ? (id: string, context: TourLookAroundContext) =>
              callback(id, context)
          : undefined;
      },
    });
  const controller = controllerRef.current;
  const snapshot = useSyncExternalStore(
    controller.subscribe,
    controller.getSnapshot,
    controller.getSnapshot,
  );
  const stopKey = JSON.stringify(options.stopIds);
  useEffect(() => {
    controller.configure(options);
  }, [controller, stopKey, options.resetKey, options.reducedMotion]);
  useEffect(() => {
    const visibility = () => {
      if (document.hidden) controller.pause();
    };
    document.addEventListener("visibilitychange", visibility);
    return () => {
      document.removeEventListener("visibilitychange", visibility);
      controller.dispose();
    };
  }, [controller]);
  return {
    ...snapshot,
    start: controller.start,
    pause: controller.pause,
    resume: controller.resume,
    next: controller.next,
    previous: controller.previous,
    goTo: controller.goTo,
    stop: controller.stop,
    retry: controller.retry,
  };
}
