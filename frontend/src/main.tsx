import React from "react";
import { Capacitor } from "@capacitor/core";
import ReactDOM from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import App from "./app/App";
import "./styles/app.css";
import "./styles/quality.css";
import "./styles/dashboard-polish.css";
import "./styles/build22.css";
import "./styles/desktop-web.css";

// Keep native Android/Windows presentation independent of wide browser layouts.
if (!Capacitor.isNativePlatform() && import.meta.env.VITE_DAYLOOP_DESKTOP !== "1") {
  document.documentElement.dataset.webWorkspace = "true";
}

try {
  const root = document.documentElement;
  const theme = localStorage.getItem("dl-theme");
  if (theme === "light" || theme === "dark") root.dataset.theme = theme;
  const preset = localStorage.getItem("dayloop:appearance-preset");
  if (preset && ["paper","calm","mono","ocean","sunset","forest","lavender","terracotta","slate","rosewood","sandstone"].includes(preset)) root.dataset.preset = preset;
  root.dataset.density = localStorage.getItem("dayloop:density") || "comfortable";
  root.dataset.motion = localStorage.getItem("dayloop:motion") || "full";
} catch { /* Browser storage can be unavailable in private modes. */ }

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </React.StrictMode>,
);

if (import.meta.env.PROD && import.meta.env.VITE_DAYLOOP_DESKTOP !== "1" && "serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    void navigator.serviceWorker.register("/sw.js").catch(() => {
      // The app remains usable when service-worker registration is unavailable.
    });
  });
}

// Remove the branded spinning startup screen when React is ready to paint.
requestAnimationFrame(() => requestAnimationFrame(() => document.getElementById("dayloop-launch")?.remove()));

// Retire workers installed by earlier development builds so edits reach the browser.
if (import.meta.env.DEV && "serviceWorker" in navigator) {
  void navigator.serviceWorker.getRegistration("/").then(async (registration) => {
    if (registration?.active?.scriptURL !== new URL("/sw.js", location.origin).href) return;
    await registration.unregister();
    const keys = await caches.keys();
    await Promise.all(keys.filter((key) => key.startsWith("dayloop-shell-"))
      .map((key) => caches.delete(key)));
    if (navigator.serviceWorker.controller) location.reload();
  }).catch(() => {});
}
