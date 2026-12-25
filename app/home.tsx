"use client";
import { useEffect, useState } from "react";
import LandingPage from "../src/components/LandingPage";
import { readShareToken } from "../src/lib/share";
import App from "./editor";

/* The front page is ready-made HTML, so it can be read without JavaScript. The app takes over
   when the editor is opened, or when the address is a "#share=…" link. */
export default function Home() {
  const [app, setApp] = useState(false);
  useEffect(() => {
    const check = () => {
      if (/^\/(app|dashboard)\/?$/.test(window.location.pathname) || readShareToken(window.location.hash)) setApp(true);
      // app/layout.tsx hides the front page for anything that looks like a share link
      else delete document.documentElement.dataset.shared;
    };
    check();
    window.addEventListener("hashchange", check);
    window.addEventListener("popstate", check);
    return () => {
      window.removeEventListener("hashchange", check);
      window.removeEventListener("popstate", check);
    };
  }, []);
  if (app) return <App />;
  return (
    <div className="front-page">
      <LandingPage onLaunchEditor={() => { window.history.pushState(null, "", "/app"); setApp(true); }} />
    </div>
  );
}
