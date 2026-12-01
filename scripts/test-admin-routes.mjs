import assert from "node:assert/strict";
import {
  ADMIN_BASE_PATH,
  ADMIN_INVITE_PATH,
  ADMIN_LOGIN_PATH,
  adminHref,
  adminSectionHref,
  isAdminRoutePath,
  isRetiredAdminPath,
  resolveAdminSection,
} from "../src/lib/admin-routes.ts";

let passed = 0;
function check(label, fn) {
  fn();
  passed += 1;
  console.log(`  PASS  ${label}`);
}

console.log("TickShow hidden admin route validation");

check("admin base is /tickshow-control", () => {
  assert.equal(ADMIN_BASE_PATH, "tickshow-control");
  assert.equal(adminHref(), "#/tickshow-control");
});

check("nested admin login and invite paths exist", () => {
  assert.equal(ADMIN_LOGIN_PATH, "tickshow-control/login");
  assert.equal(ADMIN_INVITE_PATH, "tickshow-control/invite");
  assert.ok(isAdminRoutePath("tickshow-control/login"));
  assert.ok(isAdminRoutePath("tickshow-control/invite"));
});

check("all requested nested admin sections resolve", () => {
  const expected = {
    "": "overview",
    dashboard: "overview",
    users: "customers",
    organizers: "staff",
    events: "events",
    orders: "orders",
    payments: "payments",
    refunds: "payments",
    settings: "settings",
    activity: "activity",
    "ticket-design": "ticket-design",
  };
  for (const [path, section] of Object.entries(expected)) {
    assert.equal(resolveAdminSection(path), section, path);
  }
  assert.equal(resolveAdminSection("not-a-section"), null);
});

check("sidebar links stay under the new base", () => {
  assert.equal(adminSectionHref("overview"), "#/tickshow-control/dashboard");
  assert.equal(adminSectionHref("customers"), "#/tickshow-control/users");
  assert.equal(adminSectionHref("staff"), "#/tickshow-control/organizers");
  assert.equal(adminSectionHref("settings"), "#/tickshow-control/settings");
});

check("old admin URLs are retired, not redirected", () => {
  for (const path of [
    "admin",
    "admin/dashboard",
    "admin/events",
    "admin/settings",
    "staff-access",
  ]) {
    assert.equal(isRetiredAdminPath(path), true, path);
  }
});

check("non-admin routes are untouched", () => {
  for (const path of [
    "home",
    "events",
    "event/robiul-er-niye",
    "checkout/robiul-er-niye",
    "account",
    "account/delete",
    "payment/confirmation",
    "login",
    "signup",
    "forgot-password",
    "reset-password",
    "staff-invite",
  ]) {
    assert.equal(isRetiredAdminPath(path), false, path);
    assert.equal(isAdminRoutePath(path), false, path);
  }
});

console.log(`RESULT: ${passed} passed, 0 failed`);
