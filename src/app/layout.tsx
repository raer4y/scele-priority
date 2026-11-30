import "./globals.css";
import type { Metadata, Viewport } from "next";

export const metadata: Metadata = {
  metadataBase: new URL("https://scele-checking.vercel.app"),
  title: "SCELE Priority",
  description: "Task Prioritizer and Grade Viewer for Moodle",
  manifest: "/manifest.json",
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "SCELE Priority",
  },
  formatDetection: {
    telephone: false,
  },
  openGraph: {
    title: "SCELE Priority",
    description: "Task Prioritizer and Grade Viewer for Moodle",
    url: "https://scele-checking.vercel.app",
    siteName: "SCELE Priority",
    images: [
      {
        url: "/og.png?v=2",
        width: 1200,
        height: 630,
        alt: "SCELE Priority",
      },
    ],
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: "SCELE Priority",
    description: "Task Prioritizer and Grade Viewer for Moodle",
    images: ["/og.png?v=2"],
  },
  icons: {
    icon: [
      { url: "/icon.png", type: "image/png" },
      { url: "/logo.svg", type: "image/svg+xml" },
      { url: "/favicon.ico", sizes: "any" },
    ],
    apple: [
      { url: "/apple-icon.png", sizes: "180x180", type: "image/png" },
    ],
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  interactiveWidget: "resizes-content",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f5f5f7" },
    { media: "(prefers-color-scheme: dark)", color: "#000000" },
  ],
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <head>
        <meta name="color-scheme" content="light dark" />
        <meta name="apple-mobile-web-app-capable" content="yes" />
        <meta name="mobile-web-app-capable" content="yes" />
        <meta name="apple-touch-fullscreen" content="yes" />
        <script
          dangerouslySetInnerHTML={{
            __html: `
              (function() {
                try {
                  var t = localStorage.getItem('scele-theme');
                  if (t === 'light' || t === 'dark') {
                    document.documentElement.setAttribute('data-theme', t);
                  }
                } catch (e) {}
              })();
              if (('standalone' in window.navigator) && window.navigator.standalone) {
                document.addEventListener('click', function(e) {
                  var a = e.target && e.target.closest ? e.target.closest('a') : null;
                  if (a && a.href && a.origin === window.location.origin && !a.target && !a.hasAttribute('download')) {
                    e.preventDefault();
                    window.location.href = a.href;
                  }
                }, false);
              }
            `,
          }}
        />
      </head>
      <body>
        <main>{children}</main>
      </body>
    </html>
  );
}
