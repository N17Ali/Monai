import { createContext, useCallback, useContext, useEffect, useRef, useState, type FormEvent, type PropsWithChildren } from "react";
import { ApiError } from "@shared/contracts/api";
import { authCredentialsSchema, authUserResponseSchema, type PublicUser } from "@shared/contracts/auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { api } from "@/shared/api/client";
import { SESSION_CHANNEL, SESSION_EXPIRED, setExpectedAccount } from "@/shared/api/session-fetch";

type SessionState = { status: "loading" | "anonymous" | "error" } | { status: "authenticated"; user: PublicUser };
const SessionContext = createContext<{ user: PublicUser; logout: () => Promise<void> } | undefined>(undefined);

function CredentialsForm({ onSignedIn }: { onSignedIn: (user: PublicUser) => void }) {
  const [register, setRegister] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const credentials = authCredentialsSchema.safeParse({ username: data.get("username"), password: data.get("password") });
    if (!credentials.success) {
      setError(credentials.error.issues[0]?.message ?? "اطلاعات ارسالی معتبر نیست");
      return;
    }
    if (register && credentials.data.password !== data.get("confirmPassword")) {
      setError("تکرار رمز عبور یکسان نیست");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const path = register ? "/api/auth/register" : "/api/auth/login";
      const response = authUserResponseSchema.parse(await api<unknown>(path, { method: "POST", body: JSON.stringify(credentials.data) }));
      onSignedIn(response.user);
    } catch (failure) {
      setError(failure instanceof ApiError ? failure.message : "ورود به حساب انجام نشد");
    } finally {
      setBusy(false);
    }
  }

  return <main className="grid min-h-[100dvh] place-items-center bg-background p-4">
    <section className="w-full max-w-sm rounded-2xl border border-border bg-surface p-6 shadow-sm" aria-labelledby="auth-title">
      <p className="text-sm font-bold text-primary">مانای</p>
      <h1 className="mb-5 mt-1 text-2xl font-bold" id="auth-title">{register ? "ساخت حساب" : "ورود به حساب"}</h1>
      <form className="grid gap-4" onSubmit={(event) => void submit(event)}>
        <label className="grid gap-1 text-sm font-medium">نام کاربری
          <Input name="username" dir="ltr" autoComplete="username" required minLength={3} maxLength={32} />
        </label>
        <label className="grid gap-1 text-sm font-medium">رمز عبور
          <Input name="password" dir="ltr" type="password" autoComplete={register ? "new-password" : "current-password"} required minLength={8} />
        </label>
        {register && <label className="grid gap-1 text-sm font-medium">تکرار رمز عبور
          <Input name="confirmPassword" dir="ltr" type="password" autoComplete="new-password" required minLength={8} />
        </label>}
        {error && <p className="text-sm text-expense" role="alert">{error}</p>}
        <Button type="submit" disabled={busy}>{register ? "ثبت‌نام" : "ورود"}</Button>
      </form>
      <Button className="mt-4 w-full" type="button" disabled={busy} variant="ghost" onClick={() => { setError(""); setRegister(!register); }}>
        {register ? "ورود به حساب موجود" : "ساخت حساب جدید"}
      </Button>
    </section>
  </main>;
}

export function AuthGate({ children }: PropsWithChildren) {
  const [session, setSession] = useState<SessionState>({ status: "loading" });
  const version = useRef(0);
  const channel = useRef<BroadcastChannel>(undefined);

  const loadSession = useCallback(async () => {
    const current = ++version.current;
    setSession({ status: "loading" });
    try {
      const { user } = authUserResponseSchema.parse(await api<unknown>("/api/auth/me", { cache: "no-store" }));
      if (version.current === current) {
        setExpectedAccount(user.id);
        setSession({ status: "authenticated", user });
      }
    } catch (error) {
      if (version.current === current) {
        setSession({ status: error instanceof ApiError && error.status === 401 ? "anonymous" : "error" });
      }
    }
  }, []);

  useEffect(() => {
    void loadSession();
    const onExpired = () => {
      version.current++;
      setSession({ status: "anonymous" });
    };
    const onPageShow = (event: PageTransitionEvent) => { if (event.persisted) void loadSession(); };
    window.addEventListener(SESSION_EXPIRED, onExpired);
    window.addEventListener("pageshow", onPageShow);
    if (typeof BroadcastChannel !== "undefined") {
      channel.current = new BroadcastChannel(SESSION_CHANNEL);
      channel.current.onmessage = () => void loadSession();
    }
    return () => {
      version.current++;
      window.removeEventListener(SESSION_EXPIRED, onExpired);
      window.removeEventListener("pageshow", onPageShow);
      channel.current?.close();
    };
  }, [loadSession]);

  if (session.status === "loading") return <p className="p-6 text-muted-foreground" role="status">در حال بررسی نشست…</p>;
  if (session.status === "error") return <main className="p-6">
    <p role="alert">بررسی نشست انجام نشد.</p><Button className="mt-4" onClick={() => void loadSession()}>تلاش دوباره</Button>
  </main>;
  if (session.status === "anonymous") return <CredentialsForm onSignedIn={(user) => {
    version.current++;
    setExpectedAccount(user.id);
    setSession({ status: "authenticated", user });
    channel.current?.postMessage("changed");
  }} />;
  if (session.status !== "authenticated") return null;

  async function logout() {
    await api("/api/auth/logout", { method: "POST" });
    version.current++;
    setSession({ status: "anonymous" });
    channel.current?.postMessage("changed");
  }

  // The key also gives every account a new QueryClient and chat tree. Expiry
  // and explicit logout unmount the entire private application.
  return <SessionContext.Provider key={session.user.id} value={{ user: session.user, logout }}>{children}</SessionContext.Provider>;
}

export function SessionControls() {
  const session = useContext(SessionContext);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  if (!session) return null;

  async function logout() {
    if (!session) return;
    setBusy(true);
    setError(false);
    try {
      await session.logout();
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }

  return <div className="relative ms-2">
    <Button variant="ghost" size="sm" disabled={busy} onClick={() => void logout()} aria-label={`خروج از حساب ${session.user.username}`}>خروج</Button>
    {error && <p className="absolute end-0 top-full z-30 min-w-36 rounded-md border border-border bg-surface p-2 text-sm text-expense" role="alert">خروج از حساب انجام نشد.</p>}
  </div>;
}
