import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import { Check, LoaderCircle, MessageCircle, Send } from "lucide-react";
import { t, useTranslation } from "../i18n";
import {
  ENQUIRY_INTERESTS,
  ENQUIRY_MAX_LENGTHS,
  ENQUIRY_REFERRALS,
  submitEnquiry,
  validateEnquiry,
  type EnquiryContext,
  type EnquiryFormValues,
} from "../lib/enquiries";
import { Modal } from "./Dialog";
import "./AskCraigDrawer.css";

const emptyValues: EnquiryFormValues = {
  firstName: "",
  lastName: "",
  company: "",
  email: "",
  phone: "",
  interest: "",
  referral: "",
  message: "",
};

type Errors = Partial<Record<keyof EnquiryFormValues, string>>;

export function AskCraigDrawer({
  open,
  context,
  roomNumber,
  onClose,
}: {
  open: boolean;
  context: EnquiryContext;
  roomNumber?: string;
  onClose: () => void;
}) {
  useTranslation();
  const id = useId();
  const [values, setValues] = useState<EnquiryFormValues>({ ...emptyValues });
  const [errors, setErrors] = useState<Errors>({});
  const [website, setWebsite] = useState("");
  const [failure, setFailure] = useState("");
  const [busy, setBusy] = useState(false);
  const [success, setSuccess] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  const [content, setContent] = useState<HTMLDivElement | null>(null);
  const submitting = useRef(false);
  const attempt = useRef<{ fingerprint: string; submissionId: string } | null>(
    null,
  );
  const controller = useRef<AbortController | null>(null);
  const returnFocus = useRef<HTMLElement | null>(null);
  const successHeading = useRef<HTMLHeadingElement>(null);
  const contextKey = JSON.stringify([
    context.buildingId,
    context.scanId || null,
    context.spaceId || null,
    context.deskId || null,
    context.source,
  ]);
  const activeContext = useRef(contextKey);

  useLayoutEffect(() => {
    activeContext.current = contextKey;
    setSuccess(false);
    setFailure("");
    attempt.current = null;
  }, [contextKey]);

  useLayoutEffect(() => {
    if (!open) return;
    returnFocus.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    return () => {
      const target = returnFocus.current;
      requestAnimationFrame(() => {
        if (target?.isConnected) target.focus({ preventScroll: true });
      });
    };
  }, [open]);

  useLayoutEffect(() => {
    if (!open) return;
    const drawer = content?.closest<HTMLElement>(".ask-craig-drawer");
    if (!drawer) return;
    const viewport = window.visualViewport;
    const header = document.querySelector(".experience-header");
    const docks = [
      ...document.querySelectorAll(
        ".viewer-contact-dock, .viewer-control-dock, .viewer-platform-brand",
      ),
    ];
    // Fit the floating form between the header and footer. The visual viewport
    // keeps focused fields and Send reachable above an on-screen keyboard.
    const measure = () => {
      const visibleTop = viewport?.offsetTop || 0;
      const visibleBottom =
        visibleTop + (viewport?.height || window.innerHeight);
      const keyboard =
        (viewport?.height || window.innerHeight) < window.innerHeight - 140;
      let top = Math.max(
        visibleTop + 12,
        (header?.getBoundingClientRect().bottom || visibleTop) + 12,
      );
      let bottom = Math.min(
        visibleBottom - 12,
        ...docks.map((dock) => {
          const rect = dock.getBoundingClientRect();
          return rect.height && rect.top > window.innerHeight / 2
            ? rect.top - 12
            : visibleBottom - 12;
        }),
      );
      if (keyboard || bottom - top < 240) {
        top = visibleTop + 8;
        bottom = visibleBottom - 8;
      }
      drawer.style.setProperty("--ask-craig-panel-top", `${top}px`);
      drawer.style.setProperty(
        "--ask-craig-panel-height",
        `${Math.max(0, bottom - top)}px`,
      );
    };
    measure();
    const observer = new ResizeObserver(measure);
    if (header) observer.observe(header);
    docks.forEach((dock) => observer.observe(dock));
    window.addEventListener("resize", measure);
    viewport?.addEventListener("resize", measure);
    viewport?.addEventListener("scroll", measure);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", measure);
      viewport?.removeEventListener("resize", measure);
      viewport?.removeEventListener("scroll", measure);
    };
  }, [open, content]);

  useEffect(() => () => controller.current?.abort(), []);
  useEffect(() => {
    if (success && open) successHeading.current?.focus({ preventScroll: true });
  }, [success, open]);

  function change(field: keyof EnquiryFormValues, value: string) {
    const next = { ...values, [field]: value };
    setValues(next);
    if (errors[field]) {
      const checked = validateEnquiry(next);
      setErrors((current) => ({ ...current, [field]: checked[field] }));
    }
  }

  function blur(field: keyof EnquiryFormValues) {
    const checked = validateEnquiry(values);
    setErrors((current) => ({ ...current, [field]: checked[field] }));
  }

  function fieldLabel(
    field: keyof EnquiryFormValues,
    label: string,
    required = true,
  ) {
    return (
      <label htmlFor={`${id}-${field}`}>
        {t(label)}
        {required && (
          <span className="ask-craig-required" aria-hidden="true">
            {t("(required)")}
          </span>
        )}
      </label>
    );
  }

  function fieldError(field: keyof EnquiryFormValues) {
    return errors[field] ? (
      <p className="ask-craig-field-error" id={`${id}-${field}-error`}>
        {t(errors[field]!)}
      </p>
    ) : null;
  }

  function validationProps(field: keyof EnquiryFormValues) {
    return {
      "aria-invalid": Boolean(errors[field]),
      "aria-describedby": errors[field] ? `${id}-${field}-error` : undefined,
      onBlur: () => blur(field),
    };
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting.current) return;
    const checked = validateEnquiry(values);
    setErrors(checked);
    setFailure("");
    const firstInvalid = Object.keys(checked)[0] as
      keyof EnquiryFormValues | undefined;
    if (firstInvalid) {
      const input = form.current?.elements.namedItem(firstInvalid);
      if (input instanceof HTMLElement) input.focus();
      return;
    }
    const fingerprint = JSON.stringify({ context, values, website });
    if (attempt.current?.fingerprint !== fingerprint) {
      attempt.current = { fingerprint, submissionId: crypto.randomUUID() };
    }
    submitting.current = true;
    setBusy(true);
    controller.current = new AbortController();
    const submittedContext = contextKey;
    try {
      await submitEnquiry(
        {
          context,
          values,
          website,
          submissionId: attempt.current.submissionId,
        },
        controller.current.signal,
      );
      if (activeContext.current === submittedContext) setSuccess(true);
    } catch (error) {
      if (error instanceof Error && error.name === "AbortError") return;
      if (activeContext.current !== submittedContext) return;
      setFailure(
        error instanceof Error
          ? error.message
          : "Your enquiry could not be submitted. Please try again. Your entered details have been kept.",
      );
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

  function startAnother() {
    setValues({ ...emptyValues });
    setErrors({});
    setWebsite("");
    setFailure("");
    setSuccess(false);
    attempt.current = null;
    requestAnimationFrame(() => {
      const input = form.current?.elements.namedItem("firstName");
      if (input instanceof HTMLElement) input.focus();
    });
  }

  if (!open) return null;

  return (
    <Modal
      title="Ask Craig"
      drawer
      onClose={onClose}
      className="ask-craig-drawer"
      overlayClassName="ask-craig-overlay"
    >
      <div className="ask-craig-content" ref={setContent}>
        {success ? (
          <section
            className="ask-craig-success"
            role="status"
            aria-live="polite"
          >
            <span className="ask-craig-success-icon" aria-hidden="true">
              <Check size={26} />
            </span>
            <h3 ref={successHeading} tabIndex={-1}>
              {t("Thank you for contacting Craig!")}
            </h3>
            <p>
              {t(
                "Your enquiry has been submitted successfully. Our team will get back to you soon.",
              )}
            </p>
            <button type="button" className="button primary" onClick={onClose}>
              {t("Continue exploring")}
            </button>
            <button
              type="button"
              className="text-button"
              onClick={startAnother}
            >
              {t("Send another enquiry")}
            </button>
          </section>
        ) : (
          <form
            className="ask-craig-form"
            ref={form}
            onSubmit={submit}
            noValidate
            aria-busy={busy}
          >
            <div className="ask-craig-scroll">
              <div className="ask-craig-intro">
                <span className="ask-craig-intro-icon" aria-hidden="true">
                  <MessageCircle size={21} />
                </span>
                <p>
                  {t(
                    "Have a question about ConnectLabs? Send Craig an enquiry and our team will get back to you.",
                  )}
                </p>
              </div>
              {context.source === "space" && roomNumber && (
                <p className="ask-craig-room-context">
                  {t("Enquiry about space")} <strong>{roomNumber}</strong>
                </p>
              )}
              <fieldset className="ask-craig-name" disabled={busy}>
                <legend>{t("Name")}</legend>
                <div className="ask-craig-name-grid">
                  <div className="ask-craig-field">
                    {fieldLabel("firstName", "First Name")}
                    <input
                      id={`${id}-firstName`}
                      name="firstName"
                      autoComplete="given-name"
                      required
                      maxLength={ENQUIRY_MAX_LENGTHS.firstName}
                      value={values.firstName}
                      onChange={(event) =>
                        change("firstName", event.target.value)
                      }
                      {...validationProps("firstName")}
                    />
                    {fieldError("firstName")}
                  </div>
                  <div className="ask-craig-field">
                    {fieldLabel("lastName", "Last Name")}
                    <input
                      id={`${id}-lastName`}
                      name="lastName"
                      autoComplete="family-name"
                      required
                      maxLength={ENQUIRY_MAX_LENGTHS.lastName}
                      value={values.lastName}
                      onChange={(event) =>
                        change("lastName", event.target.value)
                      }
                      {...validationProps("lastName")}
                    />
                    {fieldError("lastName")}
                  </div>
                </div>
              </fieldset>
              <div className="ask-craig-field">
                {fieldLabel("company", "Company", false)}
                <input
                  id={`${id}-company`}
                  name="company"
                  autoComplete="organization"
                  maxLength={ENQUIRY_MAX_LENGTHS.company}
                  disabled={busy}
                  value={values.company}
                  onChange={(event) => change("company", event.target.value)}
                  {...validationProps("company")}
                />
                {fieldError("company")}
              </div>
              <div className="ask-craig-field">
                {fieldLabel("email", "Email")}
                <input
                  id={`${id}-email`}
                  name="email"
                  type="email"
                  autoComplete="email"
                  autoCapitalize="none"
                  spellCheck={false}
                  required
                  maxLength={ENQUIRY_MAX_LENGTHS.email}
                  disabled={busy}
                  value={values.email}
                  onChange={(event) => change("email", event.target.value)}
                  {...validationProps("email")}
                />
                {fieldError("email")}
              </div>
              <div className="ask-craig-field">
                {fieldLabel("phone", "Phone", false)}
                <input
                  id={`${id}-phone`}
                  name="phone"
                  type="tel"
                  autoComplete="tel"
                  maxLength={ENQUIRY_MAX_LENGTHS.phone}
                  disabled={busy}
                  value={values.phone}
                  onChange={(event) => change("phone", event.target.value)}
                  {...validationProps("phone")}
                />
                {fieldError("phone")}
              </div>
              <div className="ask-craig-field">
                {fieldLabel("interest", "I'm Interested in")}
                <select
                  id={`${id}-interest`}
                  name="interest"
                  required
                  disabled={busy}
                  value={values.interest}
                  onChange={(event) => change("interest", event.target.value)}
                  {...validationProps("interest")}
                >
                  <option value="" disabled hidden>
                    {t("Select Option")}
                  </option>
                  {ENQUIRY_INTERESTS.map((option) => (
                    <option value={option} key={option}>
                      {t(option)}
                    </option>
                  ))}
                </select>
                {fieldError("interest")}
              </div>
              <div className="ask-craig-field ask-craig-field-wide">
                {fieldLabel("referral", "How did you hear about us?")}
                <select
                  id={`${id}-referral`}
                  name="referral"
                  required
                  disabled={busy}
                  value={values.referral}
                  onChange={(event) => change("referral", event.target.value)}
                  {...validationProps("referral")}
                >
                  <option value="" disabled hidden>
                    {t("Select Option")}
                  </option>
                  {ENQUIRY_REFERRALS.map((option) => (
                    <option value={option} key={option}>
                      {t(option)}
                    </option>
                  ))}
                </select>
                {fieldError("referral")}
              </div>
              <div className="ask-craig-field ask-craig-field-wide">
                {fieldLabel("message", "Message")}
                <textarea
                  id={`${id}-message`}
                  name="message"
                  required
                  rows={4}
                  maxLength={ENQUIRY_MAX_LENGTHS.message}
                  disabled={busy}
                  value={values.message}
                  onChange={(event) => change("message", event.target.value)}
                  {...validationProps("message")}
                />
                {fieldError("message")}
              </div>
              <div className="ask-craig-honeypot" aria-hidden="true">
                <label htmlFor={`${id}-website`}>
                  {t("Leave this field empty")}
                </label>
                <input
                  id={`${id}-website`}
                  name="website"
                  type="text"
                  tabIndex={-1}
                  autoComplete="off"
                  value={website}
                  onChange={(event) => setWebsite(event.target.value)}
                />
              </div>
            </div>
            <footer className="ask-craig-footer">
              {failure && (
                <p className="ask-craig-submit-error" role="alert">
                  {t(failure)}
                </p>
              )}
              <button
                type="submit"
                className="button primary ask-craig-submit"
                disabled={busy}
              >
                {busy ? (
                  <LoaderCircle
                    size={17}
                    className="ask-craig-spinner"
                    aria-hidden="true"
                  />
                ) : (
                  <Send size={16} aria-hidden="true" />
                )}
                {busy ? t("Sending…") : t("Send")}
              </button>
            </footer>
          </form>
        )}
      </div>
    </Modal>
  );
}
