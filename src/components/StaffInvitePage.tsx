import { useState } from "react";
import Brand from "./Brand";
import { useAuth } from "../lib/auth";
import { sha256Hex } from "../lib/tokens";
import { requireSupabase } from "../lib/supabase";

export default function StaffInvitePage({ token }: { token: string }) {
  const { user, loading, signOut } = useAuth();
  const [busy, setBusy] = useState(false);
  const [eventTitle, setEventTitle] = useState("");
  const [error, setError] = useState("");

  const acceptInvitation = async () => {
    if (!/^[a-f0-9]{64}$/i.test(token) || busy) return;
    setBusy(true);
    setError("");
    try {
      const { data, error: acceptError } = await requireSupabase().rpc(
        "organizer_app_accept_staff_invitation",
        { p_token_hash: await sha256Hex(token) },
      );
      if (acceptError) throw new Error(acceptError.message);
      setEventTitle(data || "your assigned event");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The invitation could not be accepted.");
    } finally {
      setBusy(false);
    }
  };

  const destination = `staff-invite?token=${token}`;
  const loginHref = `#/login?next=${encodeURIComponent(destination)}`;
  const signupHref = `#/signup?next=${encodeURIComponent(destination)}`;

  return (
    <div className="auth-page">
      <div className="auth-topbar">
        <Brand />
        <a className="auth-home-link" href="/">
          Back to TickShow
        </a>
      </div>
      <main className="auth-main auth-main-centered">
        <section className="auth-panel" aria-labelledby="staff-invite-title">
          <div className="auth-card">
            <p className="auth-card-kicker">Event staff invitation</p>
            <h1 id="staff-invite-title">
              {eventTitle ? "Invitation accepted" : "Join the event team"}
            </h1>
            {eventTitle ? (
              <>
                <p className="auth-notice" role="status">
                  Scanner access for {eventTitle} is now active. Sign in to the TickShow Organizer app to continue.
                </p>
              </>
            ) : !/^[a-f0-9]{64}$/i.test(token) ? (
              <p className="auth-error" role="alert">This invitation link is invalid.</p>
            ) : loading ? (
              <p className="auth-card-intro">Checking your TickShow account…</p>
            ) : user ? (
              <>
                <p className="auth-card-intro">
                  Signed in as <strong>{user.email}</strong>. Accepting grants scanner access only to the event in this invitation.
                </p>
                <button className="button button-primary auth-submit" type="button" disabled={busy} onClick={() => void acceptInvitation()}>
                  {busy ? "Accepting…" : "Accept invitation"}
                </button>
                <button className="button button-ghost auth-submit" type="button" onClick={() => void signOut()}>
                  Sign out and use another account
                </button>
              </>
            ) : (
              <>
                <p className="auth-card-intro">
                  Sign in with the email address this invitation was sent to. If you do not have a TickShow account, create one with that email first.
                </p>
                <a className="button button-primary auth-submit" href={loginHref}>Sign in to accept</a>
                <a className="button button-ghost auth-submit" href={signupHref}>Create a TickShow account</a>
              </>
            )}
            {error && <p className="auth-error" role="alert">{error}</p>}
          </div>
        </section>
      </main>
    </div>
  );
}
