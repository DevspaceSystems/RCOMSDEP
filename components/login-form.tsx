"use client";

import { useActionState, useState } from "react";
import { Icon } from "@/components/icon";
import { signIn, type LoginState } from "@/app/login/actions";

const initialState: LoginState = { error: "" };

export function LoginForm() {
  const [state, formAction, pending] = useActionState(signIn, initialState);
  const [showPassword, setShowPassword] = useState(false);

  return (
    <>
      {state.error ? (
        <div className="notice" role="alert">
          {state.error}
        </div>
      ) : null}
      <form className="auth-form" action={formAction}>
        <div className="field">
          <label htmlFor="email">Work email</label>
          <input
            id="email"
            type="email"
            name="email"
            placeholder="you@rcs.example"
            required
            autoFocus
            autoComplete="username"
          />
        </div>
        <div className="field">
          <label htmlFor="password">Password</label>
          <input
            id="password"
            type={showPassword ? "text" : "password"}
            name="password"
            placeholder="••••••••••"
            required
            autoComplete="current-password"
          />
        </div>
        <label className="auth-toggle">
          <input
            type="checkbox"
            checked={showPassword}
            onChange={(event) => setShowPassword(event.target.checked)}
          />
          Show password
        </label>
        <button type="submit" className="btn btn-primary btn-block btn-lg" disabled={pending}>
          {pending ? "Signing in…" : "Sign in"} <Icon name="arrow-right" size={16} />
        </button>
      </form>
    </>
  );
}
