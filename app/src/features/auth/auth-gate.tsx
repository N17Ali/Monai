import eye from "@/assets/figma/eye.svg?no-inline";
import logo from "@/assets/figma/monai-logo.png";
import back from "@/assets/figma/back.svg?no-inline";
import { FlowButton } from "@/components/ui/flow-screen";
import { PageHeading } from "@/components/ui/page-heading";
import { WaitingIndicator } from "@/components/ui/waiting-indicator";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type FormEvent, type PropsWithChildren } from "react";
import { ApiError } from "@shared/contracts/api";
import { authCredentialsSchema, authUserResponseSchema, type PublicUser } from "@shared/contracts/auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { api } from "@/shared/api/client";
import { SESSION_CHANNEL, SESSION_EXPIRED, setExpectedAccount } from "@/shared/api/session-fetch";

type SessionState = { status: "loading" | "anonymous" | "error" } | { status: "authenticated"; user: PublicUser };
const SessionContext = createContext<{ user: PublicUser; logout: () => Promise<void> } | undefined>(undefined);

function CredentialsForm({ onSignedIn }: { onSignedIn: (user: PublicUser) => void }) {
  const [register, setRegister] = useState(false);
  const [passwordVisible, setPasswordVisible] = useState(false);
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

  function toggleRegister() {
    setError("");
    setPasswordVisible(false);
    setRegister(!register);
  }

  return <main className="mx-auto min-h-dvh w-full max-w-[390px] bg-background">
    {register && <PageHeading action={<Button aria-label="بازگشت به ورود" className="size-11 rounded-[13px]" onClick={toggleRegister} variant="secondary">
      <img alt="" className="monai-icon rotate-180" src={back} />
    </Button>} subtitle="مانای" title="ساخت حساب" />}
    <section className="px-5 pt-5" aria-label={register ? "ساخت حساب" : undefined} aria-labelledby={register ? undefined : "auth-title"}>
      {!register && <>
        <img alt="مانای" className="mx-auto mb-[15px] aspect-[332/221] w-full max-w-[332px] rounded-[22px] object-cover" src={logo} />
        <h1 className="mb-2 text-[28px] leading-[46px] font-bold" id="auth-title">ورود به حساب</h1>
      </>}
      <form className="grid gap-3" onSubmit={(event) => void submit(event)}>
        <label className={cn("grid text-[13px] font-medium", register ? "gap-1.5" : "gap-2.5")}>نام کاربری
          <Input name="username" className="h-[50px] rounded-[13px] bg-surface text-right placeholder:text-[13px] dark:bg-surface" dir="ltr" placeholder="نام کاربری" autoComplete="username" required minLength={3} maxLength={32} />
        </label>
        <label className={cn("grid text-[13px] font-medium", register ? "gap-1.5" : "gap-2.5")} htmlFor="auth-password">رمز عبور
          <span className="relative block">
            <Input id="auth-password" name="password" className="h-[50px] rounded-[13px] bg-surface ps-12 text-right placeholder:text-[13px] dark:bg-surface" dir="ltr" placeholder={register ? "حداقل ۸ نویسه" : "رمز عبور"} type={passwordVisible ? "text" : "password"} autoComplete={register ? "new-password" : "current-password"} required minLength={8} />
            <Button aria-label={passwordVisible ? "پنهان کردن رمز عبور" : "نمایش رمز عبور"} aria-pressed={passwordVisible} className="absolute inset-y-0 end-1 my-auto size-10" onClick={() => setPasswordVisible(!passwordVisible)} size="icon" type="button" variant="ghost">
              <img alt="" className="monai-icon" src={eye} />
            </Button>
          </span>
        </label>
        {register && <label className="grid gap-1.5 text-[13px] font-medium">تکرار رمز عبور
          <Input name="confirmPassword" className="h-[50px] rounded-[13px] bg-surface text-right placeholder:text-[13px] dark:bg-surface" dir="ltr" placeholder="رمز عبور را دوباره وارد کن" type="password" autoComplete="new-password" required minLength={8} />
        </label>}
        {error && <p className="text-sm text-expense" role="alert">{error}</p>}
        <Button className="rounded-[15px] font-bold" type="submit" disabled={busy}>{register ? "ثبت‌نام" : "ورود"}</Button>
      </form>
      <div className="mt-3 flex items-center justify-center text-sm text-muted-foreground">
        {!register && <span>حساب نداری؟</span>}
        <FlowButton className={register ? "w-full" : "font-bold text-primary"} type="button" disabled={busy} variant={register ? "secondary" : "ghost"} onClick={toggleRegister}>
          {register ? "ورود به حساب موجود" : "ساخت حساب جدید"}
        </FlowButton>
      </div>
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

  if (session.status === "loading") return <WaitingIndicator label="در حال بررسی نشست" />;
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

  const logoutButton = <Button className="w-full rounded-[14px] border border-border" variant="secondary" disabled={busy} onClick={() => void logout()} aria-label={`خروج از حساب ${session.user.username}`}>خروج از حساب</Button>;
  const failure = error && <p className="mt-2 text-sm text-expense" role="alert">خروج از حساب انجام نشد.</p>;
  return <div>{logoutButton}{failure}</div>;
}
