"use client";

import { signIn } from "next-auth/react";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { demoEmail, demoPassword } from "@/lib/demo-account";
import { normalizedEmail } from "@/lib/validation";
import { Glyph, Mark } from "./ui";

type Provider = "google" | "github";
const errorText: Record<string, string> = {
  OAuthAccountNotLinked: "Use the sign-in method you originally used for this email.",
  OAuthCallback: "Sign-in didn’t finish. Try again or use email and password.",
  OAuthSignin: "This provider couldn’t start sign-in. Try again or use email and password.",
  AccessDenied: "Sign-in was declined. Check that your provider email is verified.",
  Configuration: "Sign-in is unavailable. Check the app’s authentication settings.",
};

export function AuthForm({ enabled, initialError }: {
  enabled: Record<Provider, boolean>; initialError?: string;
}) {
  const router = useRouter();
  const [signup, setSignup] = useState(false);
  const [busy, setBusy] = useState<Provider | "form" | "demo" | null>(null);
  const [error, setError] = useState(initialError ? errorText[initialError] || "Sign-in didn’t finish. Try again." : "");
  const providers = (["google", "github"] as const).filter(provider => enabled[provider]);

  async function authenticate(credentials: { email: string; password: string }) {
    const callbackUrl = normalizedEmail(credentials.email) === demoEmail ? "/demo" : "/conversations";
    const result = await signIn("credentials", { ...credentials, callbackUrl, redirect: false });
    if (!result?.ok || result.error) {
      throw new Error(result?.error === "TooManyAttempts" ? "Too many attempts. Try again in 15 minutes."
        : "Couldn’t sign in with that email and password. If you used a social provider before, use it again.");
    }
    router.replace(callbackUrl);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const credentials = { email: String(form.get("email")), password: String(form.get("password")) };
    setBusy("form");
    setError("");
    try {
      if (signup) {
        const response = await fetch("/api/register", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ...credentials, name: form.get("name") }),
        });
        if (!response.ok) throw new Error((await response.json()).error);
      }
      await authenticate(credentials);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Sign-in didn’t finish.");
      setBusy(null);
    }
  }

  async function openDemo() {
    setBusy("demo");
    setError("");
    try {
      await authenticate({ email: demoEmail, password: demoPassword });
    } catch {
      setError("Couldn’t open the demo. Try again.");
      setBusy(null);
    }
  }

  async function social(provider: Provider) {
    setBusy(provider);
    setError("");
    try {
      await signIn(provider, { callbackUrl: "/conversations" });
    } catch {
      setError("Sign-in didn’t finish. Try again or use email and password.");
      setBusy(null);
    }
  }

  return <main className="auth">
    <section className="auth-shell">
      <div className="auth-brand wordmark"><Mark />Whisper</div>
      <form className="auth-form" onSubmit={submit}>
        <h1>{signup ? "Create an account" : "Sign in"}</h1>
        {signup && <div className="field"><label htmlFor="name">Name</label><input className="input" id="name" name="name"
          placeholder="Your name" autoComplete="name" maxLength={60} required /></div>}
        <div className="field"><label htmlFor="email">Email address</label><input className="input" type="email"
          id="email" name="email" autoComplete="email" placeholder="you@example.com" maxLength={254} required /></div>
        <div className="field"><label htmlFor="password">Password</label><input className="input" type="password"
          id="password" name="password" autoComplete={signup ? "new-password" : "current-password"}
          placeholder="Your password" minLength={signup ? 8 : undefined} maxLength={72} required /></div>
        <button className="primary" disabled={busy !== null}>{busy === "form" ? "Please wait…" : signup ? "Create account" : "Sign in"}</button>
        {providers.length > 0 && <div className="divider">or</div>}
        {providers.map(provider => {
          const label = provider === "google" ? "Google" : "GitHub";
          return <button type="button" className="secondary oauth" disabled={busy !== null} key={provider}
            onClick={() => void social(provider)}><Glyph name={provider} size={16} />
            {busy === provider ? `Connecting to ${label}…` : `Continue with ${label}`}
          </button>;
        })}
        {error && <p className="auth-note" role="alert">{error}</p>}
        <div className="auth-foot"><span>{signup ? "Already have an account?" : "New to Whisper?"}</span>
          <button className="link" type="button" disabled={busy !== null} onClick={() => { setSignup(!signup); setError(""); }}>
            {signup ? "Sign in" : "Create an account"}
          </button>
        </div>
      </form>
      <aside className="auth-demo" aria-label="Demo account">
        <div>
          <h2>Demo account</h2>
          <p><span>Email</span> <code>{demoEmail}</code></p>
          <p><span>Password</span> <code>{demoPassword}</code></p>
        </div>
        <button type="button" className="secondary" disabled={busy !== null} onClick={() => void openDemo()}>
          {busy === "demo" ? "Opening…" : "Try demo"}
        </button>
      </aside>
    </section>
    <div className="auth-photo" aria-hidden="true" />
  </main>;
}
