import type { Metadata, Viewport } from "next";
import { Barlow, Barlow_Condensed, JetBrains_Mono } from "next/font/google";
import SiteChrome from "./SiteChrome";
import SiteFooter from "./SiteFooter";
import SortTables from "./SortTables";
import "./globals.css";
import "./stat-feel.css";

// Served from the site itself: no request to Google before the first
// paint, and no flash of a fallback face.
const body = Barlow({
  variable: "--font-body",
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  display: "swap",
});

const condensed = Barlow_Condensed({
  variable: "--font-cond",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  display: "swap",
});

// Figures in tables: fixed width, so columns line up digit under digit.
const mono = JetBrains_Mono({
  variable: "--font-mono",
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  display: "swap",
});

export const metadata: Metadata = {
  title: {
    default: "College basketball shot charts and ratings",
    template: "%s · CBB",
  },
  description:
    "Shot locations for every Division I team and player, mapped to the " +
    "floor and measured against the rest of the country.",
};

// Phone browser chrome (Safari's top bar, Android's status bar) matches
// the page instead of flashing white above a dark page.
export const viewport: Viewport = {
  themeColor: "#0E0B09",
  colorScheme: "dark",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${body.variable} ${condensed.variable} ${mono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col">
        <SiteChrome />
        {children}
        <SiteFooter />
        <SortTables />
      </body>
    </html>
  );
}
