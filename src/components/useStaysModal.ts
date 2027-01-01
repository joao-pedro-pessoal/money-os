import { useLayoutEffect, type RefObject } from "react";

/**
 * Keeps an open modal on top when its row moves. Saving can reorder the list a
 * dialog is drawn in, and a browser takes a moved dialog out of the top layer
 * while leaving it marked open: half covered, with no backdrop and no Escape.
 * Runs after every render, because the render that reorders is the one that moves it.
 */
export function useStaysModal(dialog: RefObject<HTMLDialogElement | null>) {
  useLayoutEffect(() => {
    const element = dialog.current;
    if (!element?.open || element.matches(":modal")) return;
    // Not close(): that would report a closing nobody asked for.
    element.removeAttribute("open");
    element.showModal();
  });
}
