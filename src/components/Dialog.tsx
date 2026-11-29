import { t, useTranslation } from "../i18n";
import * as Dialog from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import { useRef, type ReactNode } from "react";
export function Modal({
  title,
  children,
  onClose,
  drawer = false,
  interactive = false,
  className = "",
  overlayClassName = "",
}: {
  title: string;
  children: ReactNode;
  onClose: () => void;
  drawer?: boolean;
  interactive?: boolean;
  className?: string;
  overlayClassName?: string;
}) {
  useTranslation();
  const restoreFocus = useRef(
    document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null,
  );
  return (
    <Dialog.Root
      modal={!interactive}
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <Dialog.Portal>
        {!interactive && (
          <Dialog.Overlay className={`overlay ${overlayClassName}`} />
        )}
        <Dialog.Content
          className={
            drawer
              ? `dialog drawer ${interactive ? "owner-drawer" : ""} ${className}`
              : `dialog ${className}`
          }
          onInteractOutside={
            interactive ? (event) => event.preventDefault() : undefined
          }
          aria-describedby={undefined}
          onCloseAutoFocus={(event) => {
            if (
              restoreFocus.current?.isConnected &&
              !restoreFocus.current.closest("[inert]")
            ) {
              event.preventDefault();
              restoreFocus.current.focus({ preventScroll: true });
            }
          }}
        >
          <div className="dialog-head">
            <Dialog.Title>{t(title)}</Dialog.Title>
            <Dialog.Close className="icon-button" aria-label={t("Close")}>
              <X size={20} />
            </Dialog.Close>
          </div>
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
