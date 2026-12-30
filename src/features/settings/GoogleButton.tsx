"use client";
import { useEffect, useRef, useState } from "react";
import { GOOGLE_CLIENT_ID } from "@/store/supabase";
import { FieldError } from "@/ui/parts";
import s from "./settings.module.css";

/** The part of Google's sign-in script that Aoi uses. */
interface GoogleId {
  initialize(options: { client_id: string; nonce: string; ux_mode: "popup"; callback: (answer: { credential: string }) => void }): void;
  renderButton(parent: HTMLElement, options: Record<string, string | number>): void;
}
declare global {
  interface Window {
    google?: { accounts: { id: GoogleId } };
  }
}

const SCRIPT = "https://accounts.google.com/gsi/client";
let loading: Promise<GoogleId> | undefined;

/** Google's script, loaded only when the button is about to be shown. After a failure the next call tries again. */
const googleId = (): Promise<GoogleId> =>
  (loading ??= new Promise<GoogleId>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = SCRIPT;
    script.async = true;
    script.onload = () => (window.google ? resolve(window.google.accounts.id) : reject(new Error("Google's script didn't start")));
    script.onerror = () => {
      script.remove();
      reject(new Error("Google's script didn't load"));
    };
    document.head.append(script);
  }).catch((e: unknown) => {
    loading = undefined;
    throw e;
  }));

const sha256 = async (text: string): Promise<string> =>
  [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)))].map((b) => b.toString(16).padStart(2, "0")).join("");

/**
 * Google's own sign-in button, which Google draws. A button of ours would go through Supabase's page instead, and
 * Google would then name Supabase's address, not Aoi's, as the site people sign in to.
 * `onToken` gets Google's proof of who signed in, and the nonce that shows it was made for this button.
 */
export default function GoogleButton({ onToken }: { onToken: (token: string, nonce: string) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);
  const latest = useRef(onToken);
  latest.current = onToken;

  useEffect(() => {
    let gone = false;
    const nonce = crypto.randomUUID();
    void Promise.all([googleId(), sha256(nonce)]).then(
      ([id, hashed]) => {
        if (gone || !box.current) return;
        id.initialize({ client_id: GOOGLE_CLIENT_ID, nonce: hashed, ux_mode: "popup", callback: ({ credential }) => latest.current(credential, nonce) });
        id.renderButton(box.current, {
          theme: document.documentElement.dataset.mode === "dark" ? "filled_black" : "outline",
          size: "large", shape: "rectangular", text: "continue_with", locale: "en",
          width: Math.min(400, box.current.clientWidth), // the widest Google makes it
        });
      },
      () => !gone && setFailed(true),
    );
    return () => {
      gone = true;
    };
  }, []);

  return failed
    ? <FieldError>Google’s button couldn’t be loaded. Check your connection, or allow accounts.google.com if you block scripts, then open this again.</FieldError>
    : <div ref={box} className={s.google} />;
}
