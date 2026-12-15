import type { Metadata } from "next";
import { Poppins } from "next/font/google";
import { auth } from "@/auth";
import { Providers } from "./providers";
import { themeInitScript } from "@/lib/theme";
import "./globals.css";

// Poppins everywhere, matching the brand and the public website's headings.
const poppins = Poppins({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-sans",
  display: "swap",
});

export const metadata: Metadata = {
  title: "CBA Ops",
  description: "Cornell Business Analytics internal operations platform",
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const session = await auth();
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeInitScript }} />
      </head>
      <body className={`${poppins.variable} font-sans`}>
        <Providers session={session}>{children}</Providers>
      </body>
    </html>
  );
}
