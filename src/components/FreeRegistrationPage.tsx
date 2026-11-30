import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import type { TickShowEvent } from "../data/events";
import { formatTicketPrice, MAX_TICKETS_PER_ORDER } from "../data/bookings";
import { registerFreeEvent, type FreeRegistrationResult } from "../lib/free-registration";
import { sendPaidOrderTickets } from "../lib/payments";
import { useAuth } from "../lib/auth";
import { optimizedImageUrl, responsiveImageSrcSet } from "../lib/images";
import Brand from "./Brand";
import { Icon } from "./Icon";

export default function FreeRegistrationPage({
  event,
  isPast,
}: {
  event: TickShowEvent;
  isPast: boolean;
}) {
  const { user } = useAuth();
  const maxTickets = event.maxPerOrder || MAX_TICKETS_PER_ORDER;
  const [quantity, setQuantity] = useState(1);
  const [saving, setSaving] = useState(false);
  const [submitError, setSubmitError] = useState("");
  const [result, setResult] = useState<FreeRegistrationResult | null>(null);
  const [emailBusy, setEmailBusy] = useState(false);
  const [emailNotice, setEmailNotice] = useState("");

  useEffect(() => {
    document.title = `Free registration · ${event.title} | TickShow`;
    return () => {
      document.title = "TickShow";
    };
  }, [event.title]);

  const isCancelled = Boolean(event.isCancelled);

  const handleSubmit = async (formEvent: FormEvent<HTMLFormElement>) => {
    formEvent.preventDefault();
    if (saving) return;
    setSaving(true);
    setSubmitError("");
    const data = new FormData(formEvent.currentTarget);
    const name = String(data.get("name") ?? "");
    const phone = String(data.get("phone") ?? "");

    try {
      const created = await registerFreeEvent({
        eventSlug: event.id,
        quantity,
        buyerName: name,
        buyerPhone: phone,
      });
      setResult(created);
      setEmailNotice(created.emailNotice);
    } catch (caught: unknown) {
      setSubmitError(
        caught instanceof Error ? caught.message : "Registration could not be completed. Please try again.",
      );
    } finally {
      setSaving(false);
    }
  };

  const resendEmail = async () => {
    if (!result || emailBusy) return;
    setEmailBusy(true);
    setEmailNotice("");
    try {
      await sendPaidOrderTickets(result.orderId, true);
      setEmailNotice("A fresh ticket PDF has been emailed.");
    } catch (caught: unknown) {
      setEmailNotice(caught instanceof Error ? caught.message : "The ticket email could not be sent.");
    } finally {
      setEmailBusy(false);
    }
  };

  return (
    <div className="footer-page checkout-page">
      <div className="auth-topbar">
        <Brand />
        <a className="auth-home-link" href={`#/event/${event.id}`}>
          <Icon name="arrowLeft" size={16} /> Back to event
        </a>
      </div>

      <main className="footer-page-main checkout-main">
        <div className="page-wrap">
          <header className="checkout-header">
            <p className="section-kicker">Free registration</p>
            <h1>Reserve your free ticket</h1>
            <p className="checkout-lede">
              Register for {event.title}. Your ticket PDF will be emailed to your account address.
            </p>
          </header>

          {isCancelled || isPast ? (
            <div className="checkout-closed">
              <p className="checkout-closed-kicker">{isCancelled ? "Cancelled show" : "Sales closed"}</p>
              <h2>{isCancelled ? "This show has been cancelled" : "This event has already happened"}</h2>
              <p>
                Free registration for {event.title} is no longer open. Browse other TickShow events
                for available shows.
              </p>
              <div className="checkout-closed-actions">
                <a className="button button-primary" href={`#/event/${event.id}`}>
                  Back to event
                </a>
                <a className="button button-dark" href="/events">
                  See upcoming events
                </a>
              </div>
            </div>
          ) : result ? (
            <section className="checkout-closed" aria-live="polite">
              <p className="checkout-closed-kicker">Registration confirmed</p>
              <h2>Your free ticket is ready</h2>
              <p>
                We registered you for <strong>{result.eventTitle}</strong>. Check your inbox for the
                ticket PDF.
              </p>
              <p><strong>Reference:</strong> {result.orderNumber}</p>
              {emailNotice && <p className="checkout-hint">{emailNotice}</p>}
              <div className="checkout-closed-actions">
                <button
                  className="button button-primary"
                  type="button"
                  disabled={emailBusy}
                  onClick={() => void resendEmail()}
                >
                  {emailBusy ? "Sending ticket…" : "Resend ticket email"}
                </button>
                <a className="button button-dark" href="#/account">
                  View my orders
                </a>
              </div>
            </section>
          ) : (
            <form
              className="checkout-layout"
              onSubmit={handleSubmit}
              aria-describedby={submitError ? "free-registration-error" : undefined}
            >
              <div className="checkout-column">
                <section className="checkout-block" aria-labelledby="free-tickets-title">
                  <div className="checkout-block-head">
                    <h2 id="free-tickets-title">Tickets</h2>
                    <span>Free</span>
                  </div>
                  <div className="ticket-qty">
                    <div className="ticket-qty-controls">
                      <button
                        className="ticket-qty-button"
                        type="button"
                        aria-label="Remove one ticket"
                        disabled={quantity === 1}
                        onClick={() => setQuantity((count) => Math.max(1, count - 1))}
                      >
                        <Icon name="minus" size={18} />
                      </button>
                      <output className="ticket-qty-value" aria-live="polite">
                        {quantity}
                      </output>
                      <button
                        className="ticket-qty-button"
                        type="button"
                        aria-label="Add one ticket"
                        disabled={quantity === maxTickets}
                        onClick={() => setQuantity((count) => Math.min(maxTickets, count + 1))}
                      >
                        <Icon name="plus" size={18} />
                      </button>
                    </div>
                    <p className="ticket-qty-total">
                      <strong>Free</strong> total
                    </p>
                  </div>
                  <p className="checkout-hint">
                    Up to {maxTickets} {maxTickets === 1 ? "ticket" : "tickets"} per registration. Each
                    represents general admission for {event.venue}.
                  </p>
                </section>

                <section className="checkout-block" aria-labelledby="free-details-title">
                  <div className="checkout-block-head">
                    <h2 id="free-details-title">Your details</h2>
                    <span>Tickets are emailed to your signed-in address</span>
                  </div>
                  <div className="checkout-fields">
                    <label htmlFor="free-name">Full name</label>
                    <input
                      id="free-name"
                      name="name"
                      type="text"
                      autoComplete="name"
                      maxLength={160}
                      aria-invalid={Boolean(submitError)}
                      aria-describedby={submitError ? "free-registration-error" : undefined}
                      required
                    />
                    <label htmlFor="free-email">Email address</label>
                    <input
                      id="free-email"
                      name="email"
                      type="email"
                      autoComplete="email"
                      defaultValue={user?.email ?? ""}
                      readOnly
                      required
                    />
                    <label htmlFor="free-phone">Phone number</label>
                    <input
                      id="free-phone"
                      name="phone"
                      type="tel"
                      inputMode="tel"
                      autoComplete="tel"
                      placeholder="01XXXXXXXXX"
                      minLength={7}
                      maxLength={32}
                      aria-invalid={Boolean(submitError)}
                      aria-describedby={submitError ? "free-registration-error" : undefined}
                      required
                    />
                  </div>
                </section>

                <p className="checkout-note">
                  No payment is taken. Eligibility, capacity and the booking limit are checked on the
                  server; the ticket is issued after your registration is verified.
                </p>
                {submitError && (
                  <p className="checkout-error" id="free-registration-error" role="alert">
                    {submitError}
                  </p>
                )}
              </div>

              <aside className="checkout-summary" aria-label="Registration summary">
                <img
                  className="checkout-summary-image"
                  src={optimizedImageUrl(event.image, 800)}
                  srcSet={responsiveImageSrcSet(event.image)}
                  sizes="(max-width: 900px) 100vw, 360px"
                  alt={event.imageAlt}
                  width={1200}
                  height={675}
                  decoding="async"
                />
                <p className="event-facts-kicker">Registration summary</p>
                <h2>{event.title}</h2>
                <ul className="checkout-summary-meta">
                  <li>
                    <Icon name="calendar" size={16} />
                    <span>
                      {event.date} <span aria-hidden="true">·</span> {event.time}
                    </span>
                  </li>
                  <li>
                    <Icon name="mapPin" size={16} />
                    <span>
                      {event.venue}, {event.location}
                    </span>
                  </li>
                </ul>
                <dl className="checkout-totals">
                  <div>
                    <dt>
                      {formatTicketPrice(event.price)} × {quantity}
                    </dt>
                    <dd>Free</dd>
                  </div>
                  <div className="checkout-total-row">
                    <dt>Total</dt>
                    <dd>Free</dd>
                  </div>
                </dl>
                <button className="button button-primary checkout-pay" type="submit" disabled={saving}>
                  {saving ? "Registering…" : "Register and email my ticket"}{" "}
                  {!saving && <Icon name="arrowRight" size={18} />}
                </button>
                <p className="checkout-summary-note">
                  Your account email is used as the ticket recipient. You can resend the ticket from
                  this page or your dashboard.
                </p>
              </aside>
            </form>
          )}
        </div>
      </main>
    </div>
  );
}
