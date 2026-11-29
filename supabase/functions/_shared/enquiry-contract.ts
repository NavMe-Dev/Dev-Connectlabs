// Shared by the browser and Edge Function. No provider scripts or endpoints.
export const ENQUIRY_INTERESTS = [
  "General Information",
  "Leasing Information",
  "Taking a Tour",
  "Media Inquiry",
] as const;

export const ENQUIRY_REFERRALS = [
  "Broker",
  "Event",
  "Internet Search",
  "Social Media",
  "Word of Mouth",
  "Other",
] as const;

export type EnquiryFormValues = {
  firstName: string;
  lastName: string;
  company: string;
  email: string;
  phone: string;
  interest: string;
  referral: string;
  message: string;
};

export type EnquiryFieldErrors = Partial<
  Record<keyof EnquiryFormValues, string>
>;

export type EnquiryContext = {
  buildingId: string;
  scanId?: string | null;
  spaceId?: string | null;
  deskId?: string | null;
  source: "general" | "space";
};

export type EnquirySubmission = {
  submissionId: string;
  context: EnquiryContext;
  values: EnquiryFormValues;
  website?: string;
};

export const ENQUIRY_MAX_LENGTHS = {
  firstName: 100,
  lastName: 100,
  company: 200,
  email: 254,
  phone: 40,
  interest: 80,
  referral: 80,
  message: 5000,
} satisfies Record<keyof EnquiryFormValues, number>;

const labels: Record<keyof EnquiryFormValues, string> = {
  firstName: "First Name",
  lastName: "Last Name",
  company: "Company",
  email: "Email",
  phone: "Phone",
  interest: "I'm Interested in",
  referral: "How did you hear about us?",
  message: "Message",
};

export function normalizeEnquiryValues(value: unknown): EnquiryFormValues {
  const input = value && typeof value === "object" ? value : {};
  return Object.fromEntries(
    Object.keys(labels).map((key) => {
      const item = (input as Record<string, unknown>)[key];
      return [key, typeof item === "string" ? item.trim() : ""];
    }),
  ) as EnquiryFormValues;
}

export function validateEnquiry(input: EnquiryFormValues): EnquiryFieldErrors {
  const values = normalizeEnquiryValues(input);
  const errors: EnquiryFieldErrors = {};
  for (const key of Object.keys(labels) as (keyof EnquiryFormValues)[]) {
    if (key !== "phone" && key !== "company" && !values[key])
      errors[key] = `${labels[key]} is required.`;
    else if (values[key].length > ENQUIRY_MAX_LENGTHS[key])
      errors[key] = `Use ${ENQUIRY_MAX_LENGTHS[key]} characters or fewer.`;
    else if (/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/.test(values[key]))
      errors[key] = "Remove unsupported control characters.";
  }
  if (
    values.email &&
    !errors.email &&
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.email)
  )
    errors.email = "Enter a valid email address.";
  if (
    values.interest &&
    !errors.interest &&
    !ENQUIRY_INTERESTS.some((option) => option === values.interest)
  )
    errors.interest = "Choose an option from the list.";
  if (
    values.referral &&
    !errors.referral &&
    !ENQUIRY_REFERRALS.some((option) => option === values.referral)
  )
    errors.referral = "Choose an option from the list.";
  return errors;
}

export const ENQUIRY_UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function validEnquiryContext(value: unknown): value is EnquiryContext {
  if (!value || typeof value !== "object") return false;
  const context = value as Record<string, unknown>;
  if (
    typeof context.buildingId !== "string" ||
    !ENQUIRY_UUID_PATTERN.test(context.buildingId) ||
    !["general", "space"].includes(String(context.source))
  )
    return false;
  for (const key of ["spaceId", "scanId", "deskId"]) {
    const id = context[key];
    if (
      id != null &&
      (typeof id !== "string" || !ENQUIRY_UUID_PATTERN.test(id))
    )
      return false;
  }
  if (context.deskId && (context.source !== "space" || !context.spaceId))
    return false;
  return context.source === "space"
    ? typeof context.spaceId === "string"
    : context.spaceId == null;
}
