import { t } from "../i18n";

// Keep validation errors in their original language in React state. Resolve
// their field label and message together whenever the interface language changes.
const validations = [
  [" is required.", "{{value0}} is required."],
  [" must be a valid number.", "{{value0}} must be a valid number."],
  [" must contain valid JSON.", "{{value0}} must contain valid JSON."],
  [" must be a JSON array.", "{{value0}} must be a JSON array."],
] as const;

export function masterDataErrorText(message: string): string {
  const validation = validations.find(([suffix]) => message.endsWith(suffix));
  if (!validation) return t(message);
  const [suffix, key] = validation;
  return t(key, { value0: t(message.slice(0, -suffix.length)) });
}
