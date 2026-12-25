import { Fragment, type ReactNode } from "react";

/**
 * A translated sentence with something drawn inside it, such as a <Money>:
 * `{0}` is where `values[0]` goes. The sentence stays whole in the catalog, so
 * each language puts the figure where its grammar wants it.
 */
export default function Fill({ text, values }: { text: string; values: ReactNode[] }) {
  return <>{text.split(/\{(\d+)\}/).map((part, i) => <Fragment key={i}>{i % 2 === 1 ? values[Number(part)] : part}</Fragment>)}</>;
}
