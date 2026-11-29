"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { play } from "@/lib/sound/sound";

/** Theme and sound: both persisted in localStorage; Daylight is the default for people who ask for more contrast. */
export function useSettings() {
  const [daylight, setDaylight] = useState(false);
  const [sound, setSound] = useState(false);
  const soundRef = useRef(false);

  useEffect(() => {
    const saved = localStorage.getItem("lychgate:daylight");
    if (saved === "1" || (saved === null && window.matchMedia?.("(prefers-contrast: more)").matches)) setDaylight(true);
  }, []);
  useEffect(() => {
    document.documentElement.dataset.theme = daylight ? "daylight" : "night";
    localStorage.setItem("lychgate:daylight", daylight ? "1" : "0");
  }, [daylight]);
  useEffect(() => {
    setSound(localStorage.getItem("lychgate:sound") === "1");
  }, []);
  useEffect(() => {
    soundRef.current = sound;
    localStorage.setItem("lychgate:sound", sound ? "1" : "0");
  }, [sound]);

  const cue = useCallback((c: Parameters<typeof play>[0], force = false) => {
    if (soundRef.current) play(c, { force });
  }, []);

  return { daylight, sound, toggleDaylight: () => setDaylight((d) => !d), toggleSound: () => setSound((v) => !v), cue };
}
