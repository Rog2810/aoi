import type { Metadata } from "next";
import { DM_Sans, Fraunces, IBM_Plex_Mono, IBM_Plex_Sans, Instrument_Serif, Inter, Roboto_Flex, Saira_Semi_Condensed } from "next/font/google";
import type { ReactNode } from "react";
import PwaRegister from "@/components/PwaRegister";
import { APP_NAME } from "@/config/app";
import { ClockProvider, StoreProvider } from "@/store/react";
import Shell from "@/ui/Shell";
import { lookScript } from "@/ui/themes/registry";
import "@/ui/design.css";
import "@/ui/themes/quiet.css";
import "@/ui/themes/constellation.css";
import "@/ui/themes/glass.css";
import "@/ui/themes/tonal.css";
import "@/ui/themes/blueprint.css";
import "@/ui/themes/cuttingmat.css";
import "@/ui/themes/pastel.css";

/*
 * Root layout for rebuilt pages. The prototype's pages live in the (legacy) group with their own root layout;
 * moving between the two groups reloads the page, so their global styles never mix.
 * Fonts are downloaded at build time and served by the app itself, so they work offline.
 */
const inter = Inter({ subsets: ["latin"], variable: "--font-inter", display: "swap" });
const saira = Saira_Semi_Condensed({ subsets: ["latin"], weight: ["400", "500", "600", "700"], variable: "--font-saira", display: "swap" });
// Each of these belongs to one theme, so none is preloaded: a font downloads when a page first shows it.
const serif = Instrument_Serif({ subsets: ["latin"], weight: "400", style: ["normal", "italic"], variable: "--font-serif", display: "swap", preload: false }); // Constellation
const robotoFlex = Roboto_Flex({ subsets: ["latin"], variable: "--font-roboto-flex", display: "swap", preload: false }); // Tonal
const plexSans = IBM_Plex_Sans({ subsets: ["latin"], weight: ["400", "500", "600"], variable: "--font-plex-sans", display: "swap", preload: false }); // Blueprint
const plexMono = IBM_Plex_Mono({ subsets: ["latin"], weight: ["400", "500", "600"], variable: "--font-plex-mono", display: "swap", preload: false }); // Blueprint
const dmSans = DM_Sans({ subsets: ["latin"], variable: "--font-dm-sans", display: "swap", preload: false }); // Pastel
const fraunces = Fraunces({ subsets: ["latin"], style: ["normal", "italic"], variable: "--font-fraunces", display: "swap", preload: false }); // Pastel

export const metadata: Metadata = { title: APP_NAME, manifest: "/manifest.webmanifest" };


export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={[inter, saira, serif, robotoFlex, plexSans, plexMono, dmSans, fraunces].map((f) => f.variable).join(" ")} suppressHydrationWarning>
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
