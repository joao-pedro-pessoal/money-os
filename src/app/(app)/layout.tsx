import { EditionProvider } from "@/components/EditionContext";
import { currentInvestments } from "@/actions/releaseEdition";
import { PrivacyProvider } from "@/components/PrivacyContext";
import { ThemeProvider } from "@/components/ThemeContext";
import Nav from "@/components/Nav";
import { NavProvider } from "@/components/NavContext";
import TopBar from "@/components/TopBar";
import { pageAlerts } from "@/actions/alertData";
import { getQuickEntryOptions } from "@/actions/transactions";
import DemoNotice from "@/components/DemoNotice";
import { demoState } from "@/actions/demoState";
import QuickEntry from "@/components/QuickEntry";
import MobileNav from "@/components/MobileNav";
import { SymbolNamesProvider } from "@/components/SymbolName";
import { getSymbolNames } from "@/actions/symbolNames";
import { hasOpeningWork } from "@/actions/bankingOpening";
import ChargesOnOpen from "@/components/ChargesOnOpen";
import BankOnOpen from "@/components/BankOnOpen";

export const dynamic = "force-dynamic";

/**
 * Alerts are read here rather than on each page so the bell is present
 * everywhere. The private 15-second snapshot coalesces
 * repeated reads without consuming the public polling quota on navigation.
 */
export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const investmentsEnabled = await currentInvestments();
  const [alertState, quickEntry, symbolNames, demo, bankOpening] = await Promise.all([pageAlerts(), getQuickEntryOptions(), investmentsEnabled ? getSymbolNames() : {}, demoState(), hasOpeningWork()]);

  return (
    <EditionProvider investmentsEnabled={investmentsEnabled}>
    <ThemeProvider>
      <PrivacyProvider>
        {/* Your names for tickers, for every <SymbolName> on every page below. */}
        <SymbolNamesProvider names={symbolNames}>
        <NavProvider>
          <div className="app-frame flex">
            <Nav />
            {/*
              `min-w-0` is what stops a wide table from pushing the whole page
              sideways: a flex child defaults to min-width:auto, so its content
              sets the floor and the sidebar gets shoved off screen. With it,
              the table scrolls inside its own container instead.
            */}
            <div id="app-content" className="flex-1 min-w-0 flex flex-col">
              <TopBar alerts={alertState.alerts} alertsRetryAfter={alertState.retryAfter ?? (alertState.unavailable ? 15 : undefined)} quickEntry={<QuickEntry {...quickEntry} />} />
              {demo && <DemoNotice signedIn={demo.signedIn} />}
              <main className="app-main flex-1 p-4 md:p-8 max-w-5xl">{bankOpening && <BankOnOpen />}{!demo && <ChargesOnOpen />}{children}</main>
              <MobileNav />
            </div>
          </div>
        </NavProvider>
        </SymbolNamesProvider>
      </PrivacyProvider>
    </ThemeProvider>
    </EditionProvider>
  );
}
