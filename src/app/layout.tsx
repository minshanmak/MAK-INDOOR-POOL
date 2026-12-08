import type { Metadata } from "next";
import { Plus_Jakarta_Sans, Manrope, JetBrains_Mono } from "next/font/google";
import localFont from "next/font/local";
import "./globals.css";
import Navbar from "@/components/Navbar";
import Footer from "@/components/Footer";

const plusJakarta = Plus_Jakarta_Sans({
  subsets: ["latin"],
  weight: ["300", "400", "500", "600", "700", "800"],
  variable: "--font-plus-jakarta",
  display: "swap",
});

const manrope = Manrope({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-manrope",
  display: "swap",
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-jetbrains-mono",
  display: "swap",
});

const simplyRounded = localFont({
  src: [
    {
      path: "../../public/fonts/simply-rounded-regular.woff2",
      weight: "400",
      style: "normal",
    },
    {
      path: "../../public/fonts/simply-rounded-bold.woff2",
      weight: "700",
      style: "normal",
    },
  ],
  variable: "--font-simply-rounded",
  display: "swap",
});

const siteUrl =
  process.env.NEXT_PUBLIC_APP_URL ||
  process.env.NEXT_PUBLIC_SITE_URL ||
  "https://makindoorpool.vercel.app";

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: "M.A.K Indoor Pool | Kerala's Premier Indoor Swimming Pool (Moonniyur)",
  description: "Book public swimming sessions and exclusive family indoor pool slots online. Pristine water quality, temperature control, and complete family privacy in Kalathingalpara, Moonniyur, Malappuram, Kerala.",
  openGraph: {
    title: "M.A.K Indoor Pool | Kerala's Premier Indoor Swimming Pool",
    description: "Book public swimming sessions and exclusive family indoor pool slots online in Moonniyur, Malappuram, Kerala.",
    type: "website",
    siteName: "M.A.K Indoor Pool",
    images: [
      {
        url: "/og-image.png",
        width: 1200,
        height: 630,
        alt: "M.A.K Indoor Pool",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "M.A.K Indoor Pool | Kerala's Premier Indoor Swimming Pool",
    description: "Book public swimming sessions and exclusive family indoor pool slots online in Moonniyur, Malappuram, Kerala.",
    images: ["/og-image.png"],
  },
  icons: {
    icon: [
      { url: "/favicon.ico", sizes: "any" },
      { url: "/icon.png", type: "image/png" },
    ],
    apple: [
      { url: "/apple-touch-icon.png", sizes: "180x180", type: "image/png" },
    ],
  },
  manifest: "/manifest.json",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" className={`${plusJakarta.variable} ${manrope.variable} ${jetbrainsMono.variable} ${simplyRounded.variable}`}>
      <body className={`${plusJakarta.className} min-h-screen flex flex-col bg-slate-50 text-slate-900 antialiased selection:bg-lagoon-500 selection:text-ocean-950 font-sans`}>
        <Navbar />
        <main className="flex-1">{children}</main>
        <Footer />
      </body>
    </html>
  );
}

