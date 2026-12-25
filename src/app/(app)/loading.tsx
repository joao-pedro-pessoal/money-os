import { textForRequest } from "@/actions/pageLanguage";

/** How wide each waiting row's name is drawn, in percent. */
const ROWS = [62, 44, 54, 38, 50];

/**
 * Drawn the moment a page is chosen, until that page arrives. Without it a tap
 * changed nothing on screen for up to three quarters of a second on a weak
 * connection. It holds places, never figures: nothing here looks like a value.
 */
export default async function Loading() {
  const uiText = await textForRequest();
  return (
    <div className="page-waiting" role="status">
      <span className="sr-only">{uiText("Loading…")}</span>
      <i className="waiting-title" />
      <i className="waiting-main" />
      <div className="waiting-list">
        {ROWS.map((width) => (
          <div key={width}><i className="waiting-dot" /><i style={{ width: `${width}%` }} /><i className="waiting-amount" /></div>
        ))}
      </div>
    </div>
  );
}
