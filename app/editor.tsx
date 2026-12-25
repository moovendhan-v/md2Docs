"use client";
import dynamic from "next/dynamic";

/* The editor needs the browser, so its pages have no HTML of their own. */
const App = dynamic(() => import("../src/App"), { ssr: false });
export default App;
