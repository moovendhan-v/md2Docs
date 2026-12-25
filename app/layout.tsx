import type { Metadata } from "next";
import "katex/dist/katex.min.css";
import "./globals.css";

const title = "md2docs: Markdown to Word and PDF converter";
const description = "Turn Markdown into styled Word (.docx) and PDF files in your browser or in VS Code, with templates, diagrams, math and GitHub sync.";

export const metadata: Metadata = {
  metadataBase: new URL("https://md2docs.cybertechmind.com"),
  title,
  description,
  authors: [{ name: "Moovendhan V", url: "https://profile.cybertechmind.com" }],
  alternates: { canonical: "/" },
  openGraph: { title, description, url: "/", siteName: "md2docs", type: "website" },
  twitter: { card: "summary" },
};

/* A share link opens the shared document: don't flash the front page first. */
const markShared = `if(/[#&?]share=/.test(location.hash))document.documentElement.dataset.shared=""`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body className="antialiased">
        <script dangerouslySetInnerHTML={{ __html: markShared }} />
        {children}
      </body>
    </html>
  );
}
