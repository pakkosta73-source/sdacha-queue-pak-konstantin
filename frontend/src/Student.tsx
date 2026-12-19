import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, asApiError, serverTimeOf, type Assignment, type Booking, type User, type Window } from "./api/client";
import { addDays, fmtDay, fmtDayShort, fmtTime, msDay } from "./format";
import { Banner, Icon } from "./ui";
import { bookedView, bookingView, errorView, loadErrorView, slotView, type BannerView } from "./view";

interface Props {
  me: User;
  users: User[];
  assignments: Assignment[];
  onServerTime: (t: Date | null) => void;
}

/** The student screen — design/screens/student.html. Data comes from the API only. */
export function Student({ me, users, assignments, onServerTime }: Props) {
  const [onlyBookable, setOnlyBookable] = useState(false);
  const [windowList, setWindowList] = useState<{ windows: Window[]; onlyBookable: boolean }>({
    windows: [],
    onlyBookable: false,
  });
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [serverNow, setServerNow] = useState<Date | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [lost, setLost] = useState<string | null>(null);
  const [assignmentId, setAssignmentId] = useState<string>(assignments[0]?.id ?? "");
  const [formBanner, setFormBanner] = useState<{ view: BannerView; gotoId?: string } | null>(null);
  const [cardBanner, setCardBanner] = useState<{ id: string; view: BannerView } | null>(null);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [highlight, setHighlight] = useState<string | null>(null);
  const [loadState, setLoadState] = useState<"loading" | "ready" | "error">("loading");
  const cardRefs = useRef<Record<string, HTMLElement | null>>({});
  const loadId = useRef(0);

  const hostName = useCallback((id: string) => users.find((u) => u.id === id)?.name ?? id, [users]);
  const title = useCallback((id: string) => assignments.find((a) => a.id === id)?.title ?? id, [assignments]);

  const reload = useCallback(async () => {
    // A response for a previous filter setting can arrive after the current request.
    const id = ++loadId.current;
    try {
      // My bookings come first: their response carries X-Server-Time, which gives us "today" (not the browser).
      const my = await api.GET("/api/bookings/my");
      if (id !== loadId.current) return;
      const now = serverTimeOf(my.response);
      setServerNow(now);
      onServerTime(now);
      if (!my.data || !now) {
        setLoadState("error");
        return;
      }
      const today = msDay(now);
      const w = await api.GET("/api/windows", {
        params: { query: { from: today, to: addDays(today, 7), onlyBookable: onlyBookable ? true : undefined } },
      });
      if (id !== loadId.current) return;
      if (!w.data) {
        setLoadState("error");
        return;
      }
      setBookings(my.data);
      const windows = w.data;
      setWindowList({ windows, onlyBookable });
      if (onlyBookable) {
        setSelected((slotId) => windows.some((window) => window.slots.some((slot) => slot.id === slotId)) ? slotId : null);
      }
      setLoadState("ready");
    } catch {
      if (id === loadId.current) setLoadState("error");
    }
  }, [onlyBookable, onServerTime]);

  useEffect(() => {
    // Loading from the server is an external system; setState runs after await, not synchronously.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void reload();
    return () => {
      loadId.current += 1;
    };
  }, [reload]);

  const allSlots = useMemo(() => windowList.windows.flatMap((w) => w.slots.map((s) => ({ ...s, window: w }))), [windowList]);
  const showWindows = loadState !== "loading" && windowList.onlyBookable === onlyBookable;
  const selectedSlot = showWindows ? allSlots.find((s) => s.id === selected) ?? null : null;
  const bookingBySlot = useMemo(() => new Map(bookings.filter((b) => b.status === "active").map((b) => [b.slotId, b])), [bookings]);

  async function book() {
    if (!selectedSlot || !assignmentId || pending) return;
    setPending(true);
    setFormBanner(null);
    const { data, error } = await api.POST("/api/bookings", { body: { slotId: selectedSlot.id, assignmentId } });
    if (data) {
      setFormBanner({ view: bookedView(data, { assignmentTitle: title(data.assignmentId), host: hostName(selectedSlot.window.hostId) }) });
      setSelected(null);
      await reload();
      setPending(false);
      return;
    }
    const err = asApiError(error);
    const existing = bookings.find((b) => b.status === "active" && b.assignmentId === assignmentId) ?? null;
    const view = errorView(err.code, {
      place: "booking",
      slotStartsAt: selectedSlot.startsAt,
      assignmentTitle: title(assignmentId),
      existing,
      noShowCount: me.noShowCount,
    });
    setFormBanner({ view, gotoId: existing?.id });
    if (view.then === "mark-lost") {
      setLost(selectedSlot.id);
      setSelected(null);
    }
    if (view.then === "reload" || view.then === "mark-lost") await reload();
    setPending(false);
  }

  async function cancel(b: Booking) {
    if (pending || loadState === "loading") return;
    setPending(true);
    const { error } = await api.POST("/api/bookings/{bookingId}/cancel", { params: { path: { bookingId: b.id } }, body: {} });
    setConfirmId(null);
    if (error) {
      const view = errorView(asApiError(error).code, { place: "cancel", host: hostName(windowOf(b)?.hostId ?? "") });
      setCardBanner({ id: b.id, view });
    } else {
      setCardBanner(null);
      // The form banner could refer to this booking ("cancel the booking at 15:30 first") — after the cancellation it lies.
      setFormBanner(null);
    }
    await reload();
    setPending(false);
  }

  const windowOf = (b: Booking) => windowList.windows.find((w) => w.id === b.windowId);

  function gotoBooking(id: string) {
    setHighlight(id);
    cardRefs.current[id]?.focus();
    window.setTimeout(() => setHighlight((cur) => (cur === id ? null : cur)), 3000);
  }

  return (
    <main id="content" className="page">
      <div className="page__head">
        <h1>Book a submission</h1>
        <p className="muted">You can book and cancel no later than 2 hours before the slot starts.</p>
      </div>

      {loadState === "error" && (
        <Banner view={loadErrorView("windows")}>
          <button
            type="button"
            className="btn btn--secondary"
            onClick={() => {
              setLoadState("loading");
              void reload();
            }}
          >
            Try again
          </button>
        </Banner>
      )}

      <div className="layout-2">
        <div className="stack-lg">
          <label className="bookable-filter">
            <input
              type="checkbox"
              checked={onlyBookable}
              disabled={pending}
              onChange={(event) => {
                setLoadState("loading");
                setOnlyBookable(event.target.checked);
              }}
            />
            Bookable only
          </label>
          {loadState === "loading" && <SkeletonGrid />}
          {loadState === "ready" && windowList.windows.length === 0 && (
            <p className="muted">No windows this week. A teacher publishes windows in advance — check back later.</p>
          )}
          {showWindows && windowList.windows.map((w) =>
            w.status === "cancelled" ? (
              <section key={w.id} className="panel window--cancelled" aria-labelledby={`${w.id}-title`}>
                <div className="window-header">
                  <h2 id={`${w.id}-title`} className="window-header__date">{fmtDay(w.startsAt)}</h2>
                  <span className="window-header__time">{fmtTime(w.startsAt)}–{fmtTime(w.endsAt)}</span>
                  <span className="status-tag status-tag--danger">Window cancelled</span>
                  <span className="window-header__meta">Hosted by {hostName(w.hostId)}</span>
                </div>
                <p className="muted" style={{ marginTop: "var(--space-3)" }}>
                  Bookings in this window are cancelled and do not count as no-shows.
                </p>
              </section>
            ) : (
              <section key={w.id} className="panel" aria-labelledby={`${w.id}-title`} data-testid={`window-${w.id}`}>
                <div className="window-header">
                  <h2 id={`${w.id}-title`} className="window-header__date">{fmtDay(w.startsAt)}</h2>
                  <span className="window-header__time">{fmtTime(w.startsAt)}–{fmtTime(w.endsAt)}</span>
                  <span className="window-header__meta">
                    Hosted by {hostName(w.hostId)} · {w.slotMinutes}-minute slots
                  </span>
                  {onlyBookable ? (
                    w.slots.length > 0 && (
                      <span className="window-header__stats">
                        {w.slots.length} bookable {w.slots.length === 1 ? "slot" : "slots"}
                      </span>
                    )
                  ) : (
                    <span className="window-header__stats">
                      free {w.slots.filter((s) => !s.taken && s.bookable).length} of {w.slots.length}
                    </span>
                  )}
                </div>
                {onlyBookable && w.slots.length === 0 && (
                  <p className="muted" style={{ marginTop: "var(--space-3)" }}>No bookable slots available.</p>
                )}
                <fieldset className="slot-grid" hidden={onlyBookable && w.slots.length === 0}>
                  <legend className="visually-hidden">
                    Slots of the {fmtDay(w.startsAt)} window, {fmtTime(w.startsAt)}–{fmtTime(w.endsAt)}
                  </legend>
                  <div className="slot-grid__items">
                    {w.slots.map((s) => {
                      const mineB = bookingBySlot.get(s.id);
                      const v = slotView(s, { selectedId: selected, lostId: lost, mineTitle: mineB ? shortTitle(title(mineB.assignmentId)) : null });
                      const cls = v.variant === "selected" ? "free" : v.variant === "lost" ? "taken slot--error" : v.variant;
                      return (
                        <label key={s.id} className={`slot slot--${cls}`} data-testid={`slot-${s.id}`} data-variant={v.variant}>
                          <input
                            type="radio"
                            name="slot"
                            value={s.id}
                            disabled={!v.selectable}
                            checked={selected === s.id}
                            onChange={() => {
                              setSelected(s.id);
                              setLost(null);
                              setFormBanner(null);
                            }}
                          />
                          <span className="slot__face">
                            <span className="slot__time">{fmtTime(s.startsAt)}</span>
                            <span className="slot__label">
                              {v.variant === "closed" && <Icon id="lock" />}
                              {v.variant === "mine" && <Icon id="check" />}
                              {v.label}
                            </span>
                          </span>
                        </label>
                      );
                    })}
                  </div>
                  {!onlyBookable && <div className="slot-legend" aria-hidden="true">
                    <span><i style={{ background: "var(--slot-free-bg)", boxShadow: "inset 0 0 0 1px var(--slot-free-border)" }} />Free</span>
                    <span><i style={{ background: "var(--slot-taken-bg)", boxShadow: "inset 0 0 0 1px var(--slot-taken-border)" }} />Taken</span>
                    <span><i style={{ background: "var(--slot-mine-bg)", boxShadow: "inset 0 0 0 2px var(--slot-mine-border)" }} />Your booking</span>
                    <span><i style={{ background: "var(--slot-closed-bg)", boxShadow: "inset 0 0 0 1px var(--border)" }} />Less than 2 hours to the start</span>
                  </div>}
                </fieldset>
              </section>
            ),
          )}
        </div>

        <aside className="stack-lg" aria-label="Booking and my bookings">
          <form
            className="panel panel--raised stack"
            aria-labelledby="form-title"
            onSubmit={(e) => {
              e.preventDefault();
              void book();
            }}
          >
            <h2 id="form-title" className="panel__title">New booking</h2>
            {formBanner && (
              <Banner view={formBanner.view} id="booking-error">
                {formBanner.view.retry && (
                  <button type="button" className="btn btn--secondary" onClick={() => void book()}>
                    Try again
                  </button>
                )}
                {formBanner.view.then === "goto-booking" && formBanner.gotoId && (
                  <button type="button" className="btn btn--secondary" onClick={() => gotoBooking(formBanner.gotoId!)}>
                    Go to the booking at {fmtTime(bookings.find((b) => b.id === formBanner.gotoId)?.startsAt ?? "")}
                  </button>
                )}
              </Banner>
            )}
            <div className="field">
              <span className="small" style={{ fontWeight: 600 }}>Slot</span>
              {selectedSlot ? (
                <p>
                  <span className="num" style={{ fontSize: "var(--text-lg)", fontWeight: 600 }}>
                    {fmtTime(selectedSlot.startsAt)}–{fmtTime(selectedSlot.endsAt)}
                  </span>{" "}
                  · {fmtDay(selectedSlot.startsAt).toLowerCase()}
                </p>
              ) : (
                <p className="muted">Pick a free slot in the grid.</p>
              )}
            </div>
            <div className="field">
              <label htmlFor="assignment">Assignment</label>
              <select id="assignment" value={assignmentId} onChange={(e) => setAssignmentId(e.target.value)}>
                {assignments.map((a) => (
                  <option key={a.id} value={a.id}>{a.title}</option>
                ))}
              </select>
            </div>
            <button className={`btn btn--primary btn--block${pending ? " btn--pending" : ""}`} type="submit" disabled={!selectedSlot || pending}>
              {pending && <span className="spinner" aria-hidden="true" />}
              {selectedSlot ? `Book ${fmtTime(selectedSlot.startsAt)}` : "Book"}
            </button>
          </form>

          <section aria-labelledby="my-title" className="stack">
            <h2 id="my-title">My bookings</h2>
            {loadState === "ready" && bookings.length === 0 && <p className="muted">No bookings yet.</p>}
            {bookings.map((b) => {
              const w = windowOf(b);
              const host = hostName(w?.hostId ?? "");
              const v = bookingView(b, { serverNow, host, noShowCount: me.noShowCount });
              const why = `${b.id}-why`;
              return (
                <article
                  key={b.id}
                  id={b.id}
                  ref={(el) => {
                    cardRefs.current[b.id] = el;
                  }}
                  tabIndex={-1}
                  className={`booking${v.variant === "cancelled" ? " booking--cancelled" : ""}${highlight === b.id ? " booking--highlight" : ""}`}
                  aria-labelledby={`${b.id}-what`}
                  data-testid={`booking-${b.id}`}
                  data-variant={v.variant}
                >
                  <div className="booking__top">
                    <div>
                      <p className="booking__when">{fmtDayShort(b.startsAt)} · {fmtTime(b.startsAt)}</p>
                      <p className="booking__what" id={`${b.id}-what`}>{title(b.assignmentId)}</p>
                      {v.variant !== "cancelled" && <p className="booking__meta">Hosted by {host}</p>}
                    </div>
                    <span className={`status-tag status-tag--${v.tag.tone}`}>{v.tag.text}</span>
                  </div>
                  {cardBanner?.id === b.id && (
                    <Banner view={cardBanner.view}>
                      {cardBanner.view.retry && (
                        <button type="button" className="btn btn--secondary" disabled={pending || loadState === "loading"} onClick={() => void cancel(b)}>
                          Try again
                        </button>
                      )}
                    </Banner>
                  )}
                  {v.note && (
                    <p className="booking__note" id={why}>
                      <Icon id={v.variant === "active" ? "clock" : v.variant === "cancelled" ? "x" : "lock"} />
                      {v.note}
                    </p>
                  )}
                  {(v.variant === "active" || v.variant === "active-late") &&
                    (confirmId === b.id ? (
                      <div className="booking__confirm">
                        <span>Cancel the booking at {fmtTime(b.startsAt)}?</span>
                        <button type="button" className="btn btn--danger-quiet" disabled={pending || loadState === "loading"} onClick={() => void cancel(b)}>
                          Yes, cancel
                        </button>
                        <button type="button" className="btn btn--secondary" onClick={() => setConfirmId(null)}>
                          Keep
                        </button>
                      </div>
                    ) : (
                      <div>
                        <button
                          type="button"
                          className={v.canCancel ? "btn btn--danger-quiet" : "btn"}
                          aria-disabled={!v.canCancel}
                          aria-describedby={v.canCancel ? undefined : why}
                          onClick={() => v.canCancel && setConfirmId(b.id)}
                        >
                          Cancel booking
                        </button>
                      </div>
                    ))}
                </article>
              );
            })}
          </section>
        </aside>
      </div>
    </main>
  );
}

function SkeletonGrid() {
  return (
    <section className="panel" aria-busy="true" data-testid="windows-skeleton">
      <span className="visually-hidden">Loading the windows…</span>
      <div className="slot-grid__items" aria-hidden="true">
        {Array.from({ length: 12 }, (_, i) => (
          <div key={i} className="slot slot--skeleton">
            <span className="slot__face" />
          </div>
        ))}
      </div>
    </section>
  );
}

/** «Lab 2» → «Lab 2», «HW-3. Interpolation» → «HW-3» — the label in a narrow slot, as in the mockup. */
export function shortTitle(t: string): string {
  const hw = /^(HW-\d+)/.exec(t);
  return hw ? hw[1] : t;
}
