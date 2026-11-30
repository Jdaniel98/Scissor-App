import type { Metadata, Viewport } from "next";
import "@fontsource-variable/inter";
import "@fontsource/jetbrains-mono/400.css";
import "@fontsource/jetbrains-mono/500.css";
import "./globals.css";
import { Toaster } from "@/components/toast";

export const metadata: Metadata = {
  title: { default: "Scissor — short links you can change", template: "%s · Scissor" },
  description:
    "A free, open source URL shortener. Shorten a link, see who clicks it, and point it somewhere new without reprinting the QR code.",
};

const SESSION_FLAG = `if(document.cookie.indexOf("scissor_signed_in=")>-1)document.documentElement.setAttribute("data-session","")`;

export const viewport: Viewport = { themeColor: "#ffffff" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        {/* Before first paint: hide the prerendered signed-out view if a session probably exists. */}
        <script dangerouslySetInnerHTML={{ __html: SESSION_FLAG }} />
      </head>
      <body className="min-h-screen bg-white font-sans text-ink">
        <a href="#main" className="sr-only-focusable fixed top-2 left-2 z-50 rounded-lg bg-ink px-3 py-2 text-sm text-white">
          Skip to content
        </a>
        <Toaster>{children}</Toaster>
      </body>
    </html>
  );
}
