import Home from "./home";

const about = {
  "@context": "https://schema.org",
  "@type": "WebApplication",
  name: "md2docs",
  alternateName: "MD → Docs",
  url: "https://md2docs.cybertechmind.com/",
  description: "Convert Markdown to Word (.docx) and PDF in the browser.",
  applicationCategory: "BusinessApplication",
  operatingSystem: "Any",
  author: { "@type": "Person", "@id": "https://profile.cybertechmind.com/#person", name: "Moovendhan V", url: "https://profile.cybertechmind.com" },
};

export default function Page() {
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(about) }} />
      <Home />
    </>
  );
}
