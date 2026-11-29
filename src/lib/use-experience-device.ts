import { useEffect, useState } from "react";
import {
  experienceDeviceProfile,
  type ExperienceDeviceInput,
} from "./experience-device";

type Connection = EventTarget & { effectiveType?: string; saveData?: boolean };
type DeviceNavigator = Navigator & {
  connection?: Connection;
  mozConnection?: Connection;
  webkitConnection?: Connection;
  deviceMemory?: number;
};

function deviceInput(): ExperienceDeviceInput {
  if (typeof window === "undefined") return { width: 1280, height: 800 };
  const device = navigator as DeviceNavigator;
  const connection =
    device.connection || device.mozConnection || device.webkitConnection;
  return {
    width: window.innerWidth,
    height: window.innerHeight,
    dpr: window.devicePixelRatio,
    coarsePointer: window.matchMedia("(pointer: coarse)").matches,
    saveData: connection?.saveData,
    effectiveType: connection?.effectiveType,
    deviceMemory: device.deviceMemory,
  };
}

export function useExperienceDevice() {
  const [input, setInput] = useState(deviceInput);
  useEffect(() => {
    const update = () => setInput(deviceInput());
    const pointer = window.matchMedia("(pointer: coarse)");
    const device = navigator as DeviceNavigator;
    const connection =
      device.connection || device.mozConnection || device.webkitConnection;
    window.addEventListener("resize", update);
    window.addEventListener("orientationchange", update);
    window.visualViewport?.addEventListener("resize", update);
    pointer.addEventListener("change", update);
    connection?.addEventListener("change", update);
    return () => {
      window.removeEventListener("resize", update);
      window.removeEventListener("orientationchange", update);
      window.visualViewport?.removeEventListener("resize", update);
      pointer.removeEventListener("change", update);
      connection?.removeEventListener("change", update);
    };
  }, []);
  return experienceDeviceProfile(input);
}
