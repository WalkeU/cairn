import { useCallback, useEffect, useState } from "react";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { t } from "../i18n";

// Guards a panel/modal that holds edits which aren't saved automatically.
// `guard(action)` runs the action right away when nothing is dirty, otherwise
// asks first. Also warns on page reload/close while dirty.
export function useUnsavedGuard(dirty: boolean) {
  const [pending, setPending] = useState<(() => void) | null>(null);

  useEffect(() => {
    if (!dirty) return;
    function handleBeforeUnload(e: BeforeUnloadEvent) {
      e.preventDefault();
      e.returnValue = "";
    }
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, [dirty]);

  const guard = useCallback(
    (action: () => void) => {
      // Blur the focused field first so its save-on-blur handler runs; an
      // Escape-close would otherwise unmount it without ever blurring.
      if (document.activeElement instanceof HTMLElement) {
        document.activeElement.blur();
      }
      if (dirty) setPending(() => action);
      else action();
    },
    [dirty]
  );

  const dialog = pending ? (
    <ConfirmDialog
      title={t("layout.unsavedTitle")}
      message={t("layout.unsavedMessage")}
      confirmLabel={t("layout.unsavedDiscard")}
      danger
      onConfirm={() => {
        const action = pending;
        setPending(null);
        action();
      }}
      onCancel={() => setPending(null)}
    />
  ) : null;

  return { guard, confirming: pending !== null, dialog };
}
