/** Shared constants for the Playwright suite (imported by the config too). */
export const PORT = 3217;
// Must be `localhost`, not 127.0.0.1: the payment callback route
// redirects to the origin Next reports for the request, which is
// `http://localhost:<port>` regardless of the Host header — the
// session cookie has to live on that same origin.
export const BASE_URL = `http://localhost:${PORT}`;

export const CUSTOMER_AUTH = "e2e/.auth/customer.json";
export const ADMIN_AUTH = "e2e/.auth/admin.json";

export const PHONES = {
  customer: "09120000001",
  merchant: "09120000002",
  admin: "09120000003",
} as const;
