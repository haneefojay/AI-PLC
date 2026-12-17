import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Zoralogic",
  description: "Describe a process. Get verified PLC logic.",
};

// Typography and theme are set by the design system (see the frontend roadmap, F0).
export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className="h-full antialiased">
      <body className="flex min-h-full flex-col">{children}</body>
    </html>
  );
}
