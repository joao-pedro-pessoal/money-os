"use client";

import { useText } from "./useText";

/** The line that says what was just taken away, with the button that brings it back. */
export default function UndoToast({ title, children, onUndo, onHold, onRelease }: {
  title: string;
  children: React.ReactNode;
  onUndo: () => void;
  onHold: () => void;
  onRelease: () => void;
}) {
  const uiText = useText();
  return (
    <div role="status" className="undo-toast" onPointerEnter={onHold} onPointerLeave={onRelease} onFocus={onHold} onBlur={onRelease}>
      <span className="undo-toast-text"><strong>{title}</strong><span>{children}</span></span>
      <button type="button" onClick={onUndo}>{uiText("Undo")}</button>
    </div>
  );
}
