import type { Metadata, Viewport } from "next";

import "./globals.css";

import { AppProviders } from "@/components/providers/app-providers";
import { themeInitScript } from "@/components/theme/theme";

import { fontMono, fontSans } from "./fonts";

export const metadata: Metadata = {
  title: "Zoralogic",
  description: "Describe a process. Get PLC logic verified against a simulated plant.",
};

export const viewport: Viewport = {
  colorScheme: "light dark",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    // The theme class is set before paint by themeInitScript, so the server markup differs.
    <html
      lang="en"
      suppressHydrationWarning
      className={`${fontSans.variable} ${fontMono.variable} h-full antialiased`}
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeInitScript }} />
      </head>
      <body className="h-full">
        <AppProviders>{children}</AppProviders>
      </body>
    </html>
  );
}
