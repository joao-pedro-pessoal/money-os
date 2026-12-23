import { startDemo } from "@/actions/demo";

/** Opens the examples. A form rather than a link, so nothing starts them by loading a page ahead. */
export default function DemoButton({ className, children }: { className: string; children: React.ReactNode }) {
  return <form action={startDemo} className="contents"><button type="submit" className={className}>{children}</button></form>;
}
