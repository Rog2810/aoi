import type { Metadata } from "next";
import { Instrument_Serif, Inter, Saira_Semi_Condensed } from "next/font/google";
import type { ReactNode } from "react";
import PwaRegister from "@/components/PwaRegister";
import { APP_NAME } from "@/config/app";
import { ClockProvider, StoreProvider } from "@/store/react";
import Shell from "@/ui/Shell";
import { lookScript } from "@/ui/themes/registry";
import "@/ui/design.css";
import "@/ui/themes/quiet.css";
import "@/ui/themes/constellation.css";

/*
 * Root layout for rebuilt pages. The prototype's pages live in the (legacy) group with their own root layout;
 * moving between the two groups reloads the page, so their global styles never mix.
 * Fonts are downloaded at build time and served by the app itself, so they work offline.
 */
const inter = Inter({ subsets: ["latin"], variable: "--font-inter", display: "swap" });
const saira = Saira_Semi_Condensed({ subsets: ["latin"], weight: ["400", "500", "600", "700"], variable: "--font-saira", display: "swap" });
// Only Constellation uses it, so it isn't preloaded: it downloads when a page first shows it.
const serif = Instrument_Serif({ subsets: ["latin"], weight: "400", style: ["normal", "italic"], variable: "--font-serif", display: "swap", preload: false });

export const metadata: Metadata = { title: APP_NAME, manifest: "/manifest.webmanifest" };


export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={`${inter.variable} ${saira.variable} ${serif.variable}`} suppressHydrationWarning>
      <head>
        {/* Sets the theme and light/dark mode before the page paints, so the wrong one never flashes. */}
        <script dangerouslySetInnerHTML={{ __html: lookScript }} />
      </head>
      <body>
        <StoreProvider>
          <ClockProvider>
            <Shell>{children}</Shell>
          </ClockProvider>
        </StoreProvider>
        <PwaRegister />
      </body>
    </html>
  );
}
