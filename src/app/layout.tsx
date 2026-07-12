import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { cookies, headers } from "next/headers";
import { getTranslations } from "next-intl/server";
import { AppI18nProvider } from "@/components/AppI18nProvider";
import { LanguageToggle } from "@/components/LanguageToggle";
import { ThemeToggle } from "@/components/ThemeToggle";
import {
  isAppLocale,
  LOCALE_COOKIE_NAME,
  resolveAcceptLanguage,
} from "@/i18n/config";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("metadata");

  return {
    title: t("title"),
    description: t("description"),
  };
}

export const viewport: Viewport = {
  colorScheme: "dark light",
};

const criticalThemeStyle = `
html, body { background-color: #f7f8fc; }
html[data-theme='dark'], html[data-theme='dark'] body { background-color: #090b12; }
@media (prefers-color-scheme: dark) {
  html:not([data-theme='light']), html:not([data-theme='light']) body { background-color: #090b12; }
}`;

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const [cookieStore, headerStore] = await Promise.all([cookies(), headers()]);
  const savedTheme = cookieStore.get("otp-share-theme")?.value;
  const savedLocale = cookieStore.get(LOCALE_COOKIE_NAME)?.value;
  const locale = isAppLocale(savedLocale)
    ? savedLocale
    : resolveAcceptLanguage(headerStore.get("accept-language"));
  const [englishMessages, chineseMessages] = await Promise.all([
    import("../../messages/en.json").then((module) => module.default),
    import("../../messages/zh-CN.json").then((module) => module.default),
  ]);
  const initialTheme = savedTheme === "light" || savedTheme === "dark"
    ? savedTheme
    : undefined;
  const initialColor = initialTheme === "dark" ? "#090b12" : "#f7f8fc";

  return (
    <html
      lang={locale}
      data-theme={initialTheme}
      suppressHydrationWarning
      style={initialTheme ? { colorScheme: initialTheme, backgroundColor: initialColor } : undefined}
    >
      <head>
        <meta id="theme-color" name="theme-color" content={initialColor} />
        <style dangerouslySetInnerHTML={{ __html: criticalThemeStyle }} />
      </head>
      <body
        className={`${geistSans.variable} ${geistMono.variable} antialiased`}
      >
        <AppI18nProvider
          initialLocale={locale}
          messagesByLocale={{
            en: englishMessages,
            "zh-CN": chineseMessages,
          }}
        >
          <div className="fixed right-[max(0.75rem,env(safe-area-inset-right))] top-[max(0.75rem,env(safe-area-inset-top))] z-40 flex items-center gap-0.5">
            <LanguageToggle />
            <ThemeToggle />
          </div>
          {children}
        </AppI18nProvider>
      </body>
    </html>
  );
}
