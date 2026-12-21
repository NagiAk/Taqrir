import type { Metadata } from "next";
import { Fraunces, Geist, IBM_Plex_Sans_Arabic } from "next/font/google";
import { ErrorReporter } from "@/components/error-reporter";
import { LangProvider } from "@/components/lang-provider";
import { AuthProvider } from "@/lib/auth";
import "./globals.css";

const geist = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const arabic = IBM_Plex_Sans_Arabic({
  variable: "--font-arabic",
  subsets: ["arabic"],
  weight: ["400", "500", "600", "700"],
});
const fraunces = Fraunces({
  variable: "--font-fraunces",
  subsets: ["latin"],
  axes: ["opsz"],
});

export const metadata: Metadata = {
  title: { default: "Taqrir", template: "%s · Taqrir" },
  description:
    "Comptes rendus cliniques pour orthophonistes et psychologues au Maroc.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="fr"
      suppressHydrationWarning
      className={`${geist.variable} ${fraunces.variable} ${arabic.variable} h-full antialiased`}
    >
      <head>
        {/* The language chosen on this device, before the first paint: no left-to-right flash. */}
        <script
          dangerouslySetInnerHTML={{
            __html: `try{if(localStorage.getItem("taqrir.lang")==="ar"){document.documentElement.dir="rtl";document.documentElement.lang="ar"}}catch(e){}`,
          }}
        />
      </head>
      <body className="min-h-full font-sans">
        <ErrorReporter />
        <AuthProvider>
          <LangProvider>{children}</LangProvider>
        </AuthProvider>
      </body>
    </html>
  );
}
