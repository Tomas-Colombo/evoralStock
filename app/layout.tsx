import type { Metadata } from "next";
import localFont from "next/font/local";
import { InlineScript } from "@/components/theming/InlineScript";
import { ThemeProvider } from "@/components/theming/ThemeProvider";
import {
  DEFAULT_THEME,
  THEME_INIT_SCRIPT,
} from "@/components/theming/themeStorage";
import "./globals.css";

// Fonts ship with the repo, not `next/font/google`: that one asks Google during
// the build, and Google intermittently answers with JetBrains Mono URLs that
// Turbopack cannot parse, which fails the whole deploy.
//
// One family for everything: Archivo is variable on weight AND width. Without
// the `font-stretch` range the browser ignores the width axis that
// `.font-display` / `.font-figure` drive (globals.css).
const archivo = localFont({
  src: "./fonts/archivo-latin.woff2",
  variable: "--font-archivo",
  weight: "100 900",
  display: "swap",
  declarations: [{ prop: "font-stretch", value: "62% 125%" }],
  fallback: ["Inter", "system-ui", "sans-serif"],
});

// Mono/eyebrow — small uppercase labels, timestamps, amounts.
const jetbrainsMono = localFont({
  src: "./fonts/jetbrains-mono-latin.woff2",
  variable: "--font-jetbrains",
  weight: "400 500",
  display: "swap",
  fallback: ["ui-monospace", "SFMono-Regular", "monospace"],
});

export const metadata: Metadata = {
  title: "EvoralStock",
  description: "Multi-tenant SaaS management system for clothing store operations",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="es-AR"
      // Server-rendered default. The inline script below replaces it with the
      // stored preference before the first paint, so this is only what a
      // first-time visitor (or a browser with localStorage blocked) gets.
      data-theme={DEFAULT_THEME}
      suppressHydrationWarning
      className={`${archivo.variable} ${jetbrainsMono.variable} h-full antialiased`}
    >
      <head>
        {/* Blocking, synchronous, and deliberately before <body>: this is the
            only place that can set the theme ahead of the first paint. See
            components/theming/themeStorage.ts and the Next.js guide
            "How to prevent flash before hydration". */}
        <InlineScript html={THEME_INIT_SCRIPT} />
      </head>
      <body className="min-h-full flex flex-col">
        <ThemeProvider>
          {children}
        </ThemeProvider>
      </body>
    </html>
  );
}
