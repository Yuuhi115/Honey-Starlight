import React from "react";
import ReactDOM from "react-dom/client";
import { App } from "./App";
import { DesktopLyricsOverlay } from "./components/DesktopLyricsOverlay";
import "./index.css";

const isDesktopLyricsWindow =
  typeof window !== "undefined" &&
  new URLSearchParams(window.location.search).get("window") === "desktop-lyrics";

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    {isDesktopLyricsWindow ? <DesktopLyricsOverlay /> : <App />}
  </React.StrictMode>
);
