"use client";

import { useEffect } from "react";

export function PwaRegister() {
  useEffect(() => {
    try {
      window.localStorage.removeItem("panchayat-survey-demo-v1");
    } catch (error) {
      console.error("Could not remove retired browser-local data:", error);
    }
    if (!("serviceWorker" in navigator)) return;
    navigator.serviceWorker.register("/sw.js").catch((error) => {
      console.error("Service worker registration failed:", error);
    });
  }, []);
  return null;
}
