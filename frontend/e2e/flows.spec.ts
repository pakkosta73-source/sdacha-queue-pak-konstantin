/**
 * End-to-end scenarios: the real UI → real HTTP → the real backend with a pinned clock
 * (SERVER_NOW = 13:30 MSK, 3 December). Backend demo data: windows for 4 December; the test
 * creates its own "today" windows through the API, as a teacher would.
 */
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import type { Window } from "../src/api/client";

const API = "http://127.0.0.1:8010";
const SHOTS = "test-results/shots"; // relative to frontend/; test-results/ is in .gitignore

async function asTeacher(request: APIRequestContext, path: string, data: unknown) {
  const r = await request.post(`${API}${path}`, { data, headers: { "X-User-Id": "u-te-1" } });
  expect(r.ok(), `${path}: ${r.status()} ${await r.text()}`).toBeTruthy();
  return r.json();
}

async function login(page: Page, name: string) {
  await page.goto("/");
  await page.getByRole("button", { name: new RegExp(`^${name} ·`) }).click();
}

test("student: booking, «already booked for the assignment» refusal, cancellation", async ({ page, request }) => {
  // The "today" window 15:00–16:00 MSK: at 13:30 the 15:00 slot is closed (1.5 h), 15:30 is exactly 2 h — open (§3.4).
  const today = await asTeacher(request, "/api/windows", {
    startsAt: "2026-12-03T12:00:00Z",
    endsAt: "2026-12-03T13:00:00Z",
    slotMinutes: 30,
    hostId: "u-as-1",
  });

  await login(page, "Anna Smirnova");
  await expect(page.getByTestId("server-time")).toContainText("13:30");

  // Server flags on screen: closed / exactly at the boundary — open.
  await expect(page.getByTestId(`slot-${today.id}-1500`)).toHaveAttribute("data-variant", "closed");
  await expect(page.getByTestId(`slot-${today.id}-1530`)).toHaveAttribute("data-variant", "free");

  // 1. Booking for 4 December 15:30, HW-3.
  await page.getByTestId("slot-w-1-1530").click();
  await page.getByLabel("Assignment").selectOption({ label: "HW-3. Interpolation" });
  const created = page.waitForResponse((r) => r.url().endsWith("/api/bookings") && r.request().method() === "POST");
  await page.getByRole("button", { name: "Book 15:30" }).click();
  const ok = await created;
  expect(ok.status()).toBe(201);
  expect(ok.request().headers()["x-user-id"]).toBe("u-st-1");
  const booking = await ok.json();
  await expect(page.getByTestId("banner")).toContainText("You are booked");
  await expect(page.getByTestId("slot-w-1-1530")).toHaveAttribute("data-variant", "mine");
  await expect(page.getByTestId(`booking-${booking.id}`)).toHaveAttribute("data-variant", "active");

  // 2. A second slot for the same assignment → 409 ASSIGNMENT_ALREADY_BOOKED (§3.2).
  await page.getByTestId("slot-w-1-1600").click();
  await page.getByLabel("Assignment").selectOption({ label: "HW-3. Interpolation" });
  const refused = page.waitForResponse((r) => r.url().endsWith("/api/bookings") && r.request().method() === "POST");
  await page.getByRole("button", { name: "Book 16:00" }).click();
  const no = await refused;
  expect(no.status()).toBe(409);
  expect((await no.json()).code).toBe("ASSIGNMENT_ALREADY_BOOKED");
  const banner = page.getByTestId("banner");
  await expect(banner).toContainText("You are already booked for “HW-3. Interpolation”");
  await expect(banner).toContainText("ASSIGNMENT_ALREADY_BOOKED · reglament §3.2");
  await page.screenshot({ path: `${SHOTS}/student-409.png`, fullPage: true, animations: "disabled" });

  // «Go to the booking» moves the focus to the existing booking card.
  await banner.getByRole("button", { name: "Go to the booking at 15:30" }).click();
  const card = page.getByTestId(`booking-${booking.id}`);
  await expect(card).toBeFocused();

  // 3. Cancellation through the confirmation inside the card.
  await card.getByRole("button", { name: "Cancel booking" }).click();
  const cancelled = page.waitForResponse((r) => r.url().endsWith(`/api/bookings/${booking.id}/cancel`));
  await card.getByRole("button", { name: "Yes, cancel" }).click();
  expect((await cancelled).status()).toBe(200);
  await expect(card).toHaveAttribute("data-variant", "cancelled");
  await expect(card).toContainText("You cancelled the booking");
  await expect(page.getByTestId("slot-w-1-1530")).toHaveAttribute("data-variant", "free");
  // The banner «cancel the booking at 15:30 first» is stale after the cancellation and must disappear.
  await expect(page.getByTestId("banner")).toHaveCount(0);
  // Now the same booking at 16:00 goes through.
  const again = page.waitForResponse((r) => r.url().endsWith("/api/bookings") && r.request().method() === "POST");
  await page.getByRole("button", { name: "Book 16:00" }).click();
  expect((await again).status()).toBe(201);
  await expect(page.getByTestId("slot-w-1-1600")).toHaveAttribute("data-variant", "mine");
  await page.screenshot({ path: `${SHOTS}/student-after-cancel.png`, fullPage: true, animations: "disabled" });
});

test("student: toggling bookable slots keeps empty windows and allows booking", async ({ page, request }) => {
  const mixed = await asTeacher(request, "/api/windows", {
    startsAt: "2026-12-03T12:15:00Z",
    endsAt: "2026-12-03T13:15:00Z",
    slotMinutes: 30,
    hostId: "u-as-1",
  });
  const empty = await asTeacher(request, "/api/windows", {
    startsAt: "2026-12-03T11:45:00Z",
    endsAt: "2026-12-03T12:00:00Z",
    slotMinutes: 15,
    hostId: "u-as-1",
  });
  const waitForWindows = () => page.waitForResponse((response) =>
    new URL(response.url()).pathname === "/api/windows" && response.request().method() === "GET",
  );
  const initial = waitForWindows();
  await login(page, "Anna Smirnova");
  expect(new URL((await initial).url()).searchParams.has("onlyBookable")).toBe(false);
  const toggle = page.getByRole("checkbox", { name: "Bookable only" });
  const lateSlot = page.getByTestId(`slot-${mixed.id}-1515`);
  const freeSlot = page.getByTestId(`slot-${mixed.id}-1545`);
  const emptyWindow = page.getByTestId(`window-${empty.id}`);
  await expect(toggle).not.toBeChecked();
  await expect(lateSlot).toBeVisible();
  await expect(emptyWindow.getByRole("radio")).toHaveCount(1);

  const filtered = waitForWindows();
  await toggle.check();
  const response = await filtered;
  expect(response.ok()).toBe(true);
  expect(new URL(response.url()).searchParams.get("onlyBookable")).toBe("true");
  const returned: Window[] = await response.json();
  expect(returned.find((w) => w.id === mixed.id)?.slots).toMatchObject([
    { id: mixed.slots[1].id, bookable: true },
  ]);
  expect(returned.find((w) => w.id === empty.id)?.slots).toEqual([]);
  await expect(lateSlot).toHaveCount(0);
  await expect(freeSlot).toBeVisible();
  await expect(page.getByTestId(`window-${mixed.id}`)).toContainText("1 bookable slot");
  await expect(emptyWindow.getByRole("heading")).toBeVisible();
  await expect(emptyWindow.getByText("No bookable slots available.")).toBeVisible();

  await freeSlot.click();
  await page.getByLabel("Assignment").selectOption({ label: "HW-1. Numerical errors" });
  const created = page.waitForResponse((r) => r.url().endsWith("/api/bookings") && r.request().method() === "POST");
  const refreshed = waitForWindows();
  await page.getByRole("button", { name: "Book 15:45" }).click();
  expect((await created).status()).toBe(201);
  expect(new URL((await refreshed).url()).searchParams.get("onlyBookable")).toBe("true");
  await expect(page.getByTestId(`window-${mixed.id}`).getByText("No bookable slots available.")).toBeVisible();

  const unfiltered = waitForWindows();
  await toggle.uncheck();
  expect(new URL((await unfiltered).url()).searchParams.has("onlyBookable")).toBe(false);
  await expect(lateSlot).toBeVisible();
  await expect(freeSlot).toHaveAttribute("data-variant", "mine");
  await expect(emptyWindow.getByRole("radio")).toHaveCount(1);
});

test("teacher: marking a no-show in the day schedule", async ({ page, request }) => {
  // The "today" window 13:00–14:00 MSK with three bookings — from the backend demo data (app/db.py seed_demo):
  // the bookings were made in the morning. Nobody books a started slot retroactively (D-21).
  const r = await request.get(`${API}/api/windows?from=2026-12-03&to=2026-12-03`, { headers: { "X-User-Id": "u-te-1" } });
  expect(r.ok()).toBeTruthy();
  const w = (await r.json()).find((x: { hostId: string; startsAt: string }) => x.hostId === "u-te-1" && x.startsAt === "2026-12-03T10:00:00Z");
  expect(w, "demo window for today 13:00 MSK").toBeTruthy();

  await login(page, "Egor Kulikov");
  await expect(page.getByRole("heading", { name: "Day schedule" })).toBeVisible();
  await expect(page.getByLabel("Date")).toHaveValue("2026-12-03");

  const row = page.getByTestId(`row-${w.id}-1315`);
  await expect(row).toHaveAttribute("data-variant", "due");
  await expect(page.getByTestId(`row-${w.id}-1330`)).toHaveAttribute("data-variant", "now");
  await expect(page.getByTestId(`row-${w.id}-1345`)).toHaveAttribute("data-variant", "empty");

  const put = page.waitForResponse((r) => r.url().includes("/attendance") && r.request().method() === "PUT");
  // The segment's transparent input lies above the label (design/components.css .seg input) — a user click
  // lands on it. The test does the same: the radio button by its accessible name.
  await row.getByRole("radio", { name: "No-show" }).click();
  const res = await put;
  expect(res.status()).toBe(200);
  expect(res.request().postDataJSON()).toEqual({ attendance: "no_show" });
  expect((await res.json()).attendance).toBe("no_show");
  await expect(row.getByRole("radio", { name: "No-show" })).toBeChecked();
  await expect(page.locator("section", { has: row }).getByText(/no-shows 1/)).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/teacher-no-show.png`, fullPage: true, animations: "disabled" });
});
