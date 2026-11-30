import { useEffect } from "react";
import type { TickShowEvent } from "../data/events";
import { formatTicketPrice } from "../data/bookings";
import { optimizedImageUrl, responsiveImageSrcSet } from "../lib/images";
import Brand from "./Brand";
import { Icon } from "./Icon";

export default function EventPage({
  event,
  isPast,
}: {
  event: TickShowEvent;
  isPast: boolean;
}) {
  useEffect(() => {
    document.title = `${event.title}${event.isCancelled ? " (Cancelled)" : ""} | TickShow`;
    return () => {
      document.title = "TickShow";
    };
  }, [event.title, event.isCancelled]);

  const isCancelled = Boolean(event.isCancelled);

  return (
    <div className="footer-page event-page">
      <div className="auth-topbar">
        <Brand />
        <a className="auth-home-link" href="/events">
          <Icon name="arrowLeft" size={16} /> All events
        </a>
      </div>

      <main className="footer-page-main event-page-main">
        <div className="page-wrap">
          <header className="event-page-header">
            <p className="section-kicker">
              {event.category} <span aria-hidden="true">·</span>{" "}
              {isCancelled ? "Cancelled show" : isPast ? "Past event" : event.status}
            </p>
            <h1>{event.title}</h1>
            <div className="event-page-header-actions">
              {isCancelled || isPast ? (
                <a className="button button-primary" href="/events">
                  See upcoming events <Icon name="arrowRight" size={18} />
                </a>
              ) : (
                <a className="button button-primary" href={`#/checkout/${event.id}`}>
                  {event.price === 0 ? "Register free" : "Get tickets"}{" "}
                  <Icon name="arrowRight" size={18} />
                </a>
              )}
              <a className="button button-ghost" href="/events">
                Browse all events
              </a>
            </div>
            {isCancelled && (
              <div className="event-cancelled-banner" role="alert">
                <strong>THIS SHOW IS CANCELLED</strong>
                <span>Tickets are no longer on sale. Please check other TickShow events.</span>
              </div>
            )}
            <p className="event-page-lede">{event.about}</p>
          </header>

          <img
            className="event-page-hero"
            src={optimizedImageUrl(event.image, 1200)}
            srcSet={responsiveImageSrcSet(event.image)}
            sizes="(max-width: 900px) 100vw, 960px"
            alt={event.imageAlt}
            width={1200}
            height={675}
            decoding="async"
          />

          <div className="event-page-layout">
            <div className="event-page-body">
              <section aria-labelledby="event-lineup-title">
                <h2 id="event-lineup-title">Lineup</h2>
                <ol className="event-lineup">
                  {event.lineup.map((item, index) => (
                    <li key={`${item.name}-${item.role}`}>
                      <span className="event-lineup-index" aria-hidden="true">
                        {String(index + 1).padStart(2, "0")}
                      </span>
                      <strong>{item.name}</strong>
                      <span className="event-lineup-role">{item.role}</span>
                    </li>
                  ))}
                </ol>
              </section>

              <p className="event-page-note">
                {isCancelled
                  ? "This show was cancelled by TickShow. Any paid orders are handled separately through the account page."
                  : isPast
                    ? "This event has finished and is kept in the TickShow archive."
                    : "Tickets are sold through Stripe TEST MODE. Use a Stripe test card; no real money is charged."}
              </p>
            </div>

            <aside className="event-facts" aria-label="Event details">
              <p className="event-facts-kicker">
                {isPast ? "Archive record" : "Event details"}
              </p>
              <dl>
                <div>
                  <dt>Date</dt>
                  <dd>{event.date}</dd>
                </div>
                <div>
                  <dt>Time</dt>
                  <dd>{event.time}</dd>
                </div>
                <div>
                  <dt>Venue</dt>
                  <dd>{event.venue}</dd>
                </div>
                <div>
                  <dt>Location</dt>
                  <dd>{event.location}</dd>
                </div>
                <div>
                  <dt>{isPast ? "Ticket price was" : "Tickets from"}</dt>
                  <dd className="event-facts-price">{formatTicketPrice(event.price)}</dd>
                </div>
                <div>
                  <dt>Status</dt>
                  <dd>{event.status}</dd>
                </div>
              </dl>
              {isCancelled || isPast ? (
                <a className="button button-primary event-facts-cta" href="/events">
                  See upcoming events <Icon name="arrowRight" size={18} />
                </a>
              ) : (
                <a
                  className="button button-primary event-facts-cta"
                  href={`#/checkout/${event.id}`}
                >
                  {event.price === 0 ? "Register free" : "Get tickets"}{" "}
                  <Icon name="arrowRight" size={18} />
                </a>
              )}
              {isCancelled ? (
                <p className="event-facts-note">This show is cancelled, so tickets are no longer available.</p>
              ) : isPast ? (
                <p className="event-facts-note">
                  This event has finished, so tickets are no longer on sale.
                </p>
              ) : (
                <p className="event-facts-note">
                  {`${formatTicketPrice(event.price)} per ticket · account required · up to ${event.maxPerOrder} per booking`}
                </p>
              )}
            </aside>
          </div>
        </div>
      </main>
    </div>
  );
}
