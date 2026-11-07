import { Suspense } from "react";

import { LoginForm } from "./login-form";

export const metadata = {
  title: "Log in — DataRights",
};

export default function LoginPage() {
  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-5 py-12 md:px-12">
      <Suspense fallback={<p className="text-sm text-muted-foreground">Loading…</p>}>
        <LoginForm />
      </Suspense>
    </div>
  );
}
