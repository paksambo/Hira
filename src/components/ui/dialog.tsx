"use client";

import * as React from "react";
import { cn } from "@/lib/utils";

export interface DialogProps {
  open: boolean;
  onClose: () => void;
  ariaLabelledBy?: string;
  ariaLabel?: string;
  closedBy?: "any" | "closerequest" | "none";
  returnFocusTo?: React.RefObject<HTMLElement | null>;
  className?: string;
  children: React.ReactNode;
}

function isPointerOutsideDialog(
  event: React.PointerEvent<HTMLDialogElement>,
  dialog: HTMLDialogElement
): boolean {
  const rect = dialog.getBoundingClientRect();
  return (
    event.clientX < rect.left ||
    event.clientX > rect.right ||
    event.clientY < rect.top ||
    event.clientY > rect.bottom
  );
}

export function Dialog({
  open,
  onClose,
  ariaLabelledBy,
  ariaLabel,
  closedBy = "any",
  returnFocusTo,
  className,
  children,
}: DialogProps) {
  const dialogRef = React.useRef<HTMLDialogElement>(null);
  const openerRef = React.useRef<HTMLElement | null>(null);
  const pressedOutsideRef = React.useRef(false);
  const wasOpenRef = React.useRef(false);
  const onCloseRef = React.useRef(onClose);
  onCloseRef.current = onClose;

  const restoreFocus = React.useCallback(() => {
    const opener = openerRef.current;
    openerRef.current = null;
    requestAnimationFrame(() => {
      if (opener && opener.isConnected) {
        opener.focus();
        return;
      }
      const fallback = returnFocusTo?.current;
      if (fallback && fallback.isConnected) {
        fallback.focus();
      }
    });
  }, [returnFocusTo]);

  React.useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (open && !dialog.open) {
      const active = document.activeElement;
      openerRef.current =
        active instanceof HTMLElement &&
        active !== document.body &&
        active !== document.documentElement
          ? active
          : null;
      wasOpenRef.current = true;
      dialog.showModal();
    } else if (!open && dialog.open) {
      wasOpenRef.current = false;
      dialog.close();
      restoreFocus();
    } else if (!open && wasOpenRef.current) {
      wasOpenRef.current = false;
      restoreFocus();
    }
  }, [open, restoreFocus]);

  function handlePointerDown(event: React.PointerEvent<HTMLDialogElement>) {
    if (closedBy !== "any") return;
    const dialog = dialogRef.current;
    if (!dialog || "closedBy" in HTMLDialogElement.prototype) return;
    pressedOutsideRef.current = isPointerOutsideDialog(event, dialog);
  }

  function handlePointerUp(event: React.PointerEvent<HTMLDialogElement>) {
    if (closedBy !== "any") return;
    const dialog = dialogRef.current;
    if (!dialog || "closedBy" in HTMLDialogElement.prototype) return;
    if (pressedOutsideRef.current && isPointerOutsideDialog(event, dialog)) {
      dialog.close();
    }
    pressedOutsideRef.current = false;
  }

  function handleNativeClose() {
    if (closedBy === "none" && open) {
      const dialog = dialogRef.current;
      if (dialog && !dialog.open) {
        dialog.showModal();
      }
      return;
    }
    if (wasOpenRef.current) {
      wasOpenRef.current = false;
      onCloseRef.current();
      restoreFocus();
    }
  }

  function handleNativeCancel(event: React.SyntheticEvent<HTMLDialogElement>) {
    if (closedBy === "none") {
      event.preventDefault();
    }
  }

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={ariaLabelledBy}
      aria-label={ariaLabel}
      {...({ closedby: closedBy } as Record<string, string>)}
      onPointerDown={handlePointerDown}
      onPointerUp={handlePointerUp}
      onCancel={handleNativeCancel}
      onClose={handleNativeClose}
      className={cn(
        "m-auto max-h-[calc(100dvh-2rem)] overflow-y-auto overscroll-contain rounded-[var(--hira-radius-card)] border border-[var(--hira-border)] bg-[var(--hira-surface)] text-[var(--hira-ink)] shadow-xl",
        className
      )}
    >
      {children}
    </dialog>
  );
}
