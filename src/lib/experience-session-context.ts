import { createContext, useContext } from "react";

export type ExperienceProtection = (
  source: string,
  active: boolean,
  token?: string,
) => void;

export const ExperienceSessionContext = createContext<ExperienceProtection>(
  () => {},
);

export function useExperienceProtection() {
  return useContext(ExperienceSessionContext);
}
