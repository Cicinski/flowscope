import type { Flow } from "../model";

export const sessionLogin: Flow = {
  id: "session-login",
  title: "Password + MFA login with a session cookie",
  category: "Basics",
  level: "basics",
  summary:
    "How a classic web app logs a user in by itself: check the password against a stored hash, ask for a second factor, then hand the browser a [[session]] cookie so it does not have to log in on every click.",
  whereYouSeeIt:
    "Every web app with its own login form, the admin console of most products, and inside every identity provider (the IdP itself logs users in exactly like this).",
  actors: [
    { id: "browser", label: "Browser", kind: "browser" },
    { id: "app", label: "Web app backend", kind: "app" },
    { id: "db", label: "User database", kind: "store" },
  ],
  steps: [
    {
      id: "visit",
      from: "browser",
      to: "app",
      kind: "request",
      label: "GET /account",
      title: "The user opens a protected page",
      explain: {
        new: "HTTP has no memory: every request arrives on its own. The app looks for a session cookie to recognise the user, finds none, and sends them to the login page.",
        engineer: "No `Cookie` header with a valid session ID, so the app responds `302 Location: /login?return_to=/account`.",
      },
      artefacts: [{ kind: "http", label: "Request", value: "GET /account HTTP/1.1\nHost: app.example.com" }],
    },
    {
      id: "submit",
      from: "browser",
      to: "app",
      kind: "request",
      label: "POST /login (username, password)",
      title: "The user submits the login form",
      explain: {
        new: "The user types their username and password; the browser sends them to the app over an encrypted (HTTPS) connection.",
        engineer:
          "Form POST over TLS with an anti-[[CSRF]] token. The password is in the body, never in the URL (URLs end up in logs and history).",
        security:
          "Credential stuffing (trying leaked username/password pairs from other sites) hits this endpoint. Rate-limit per account **and** per IP, and use bot detection.",
      },
      checks: ["anti-CSRF token is valid", "rate limit for this account and IP is not exceeded"],
      artefacts: [
        {
          kind: "http",
          label: "Request",
          value:
            "POST /login HTTP/1.1\nHost: app.example.com\nContent-Type: application/x-www-form-urlencoded\n\nusername=jane.doe&password=correct-horse-battery-staple&csrf=Wq3...",
        },
      ],
    },
    {
      id: "lookup",
      from: "app",
      to: "db",
      kind: "request",
      label: "SELECT hash WHERE username=?",
      title: "The app loads the stored password hash",
      explain: {
        new: "The database does **not** store the password, only a [[password hash]]: a one-way fingerprint. Even the app cannot turn it back into the password.",
        engineer: "Parameterised query by username. Returns the hash string, MFA enrolment and account status.",
        security: "Use a parameterised query: string-concatenated SQL here is the classic SQL injection login bypass.",
      },
    },
    {
      id: "hash",
      from: "db",
      to: "app",
      kind: "response",
      label: "argon2id hash, mfa=totp",
      title: "The database returns the hash",
      explain: {
        new: "The stored value contains the algorithm, its cost settings, a random salt and the hash. The salt makes identical passwords look different for every user.",
        engineer: "PHC string format. Argon2id with memory and time cost tuned so one guess takes ~50–100 ms on the server.",
      },
      artefacts: [
        {
          kind: "text",
          label: "Stored password hash (PHC format)",
          value: "$argon2id$v=19$m=65536,t=3,p=4$c2FsdHNhbHRzYWx0$N0tAr34lH4shJu5tAnExAmpLeVaLu3",
        },
      ],
    },
    {
      id: "verify",
      from: "app",
      to: "app",
      kind: "internal",
      label: "argon2 verify",
      title: "The app checks the password",
      explain: {
        new: "The app hashes the typed password with the same salt and settings and compares the result with the stored hash. A match means the password was right.",
        engineer:
          "`argon2.verify(stored, submitted)`. Return the **same** generic error and take the same time whether the user does not exist or the password is wrong.",
        security:
          "Different messages (\"unknown user\" vs \"wrong password\") or timing differences let attackers enumerate valid usernames.",
      },
      checks: ["password matches the stored hash", "account is enabled and not locked"],
    },
    {
      id: "mfa-prompt",
      from: "app",
      to: "browser",
      kind: "response",
      label: "200 enter your code",
      title: "The app asks for the second factor",
      explain: {
        new: "A correct password is not enough. The app asks for something only the user **has**: here a 6-digit code from an authenticator app ([[MFA]]).",
        engineer:
          "The app stores a short-lived *pre-auth* state (user ID, password verified, not yet fully logged in). It must not grant access to anything else.",
        security:
          "Codes can be phished by a fake login page that relays them in real time. Phishing-resistant factors ([[passkey]], FIDO2) bind the login to the real site's origin.",
      },
    },
    {
      id: "mfa-submit",
      from: "browser",
      to: "app",
      kind: "request",
      label: "POST /mfa code=492039",
      title: "The user enters the code",
      explain: {
        new: "The authenticator app and the server share a secret. Both compute a code from that secret and the current time, so they agree without talking to each other.",
        engineer: "[[TOTP]] (RFC 6238): HMAC-SHA1 over the 30-second time step, truncated to 6 digits. Accept ±1 step for clock drift.",
      },
      checks: ["code matches the current (±1) time step", "code has not been used before", "MFA attempt limit not exceeded"],
    },
    {
      id: "session",
      from: "app",
      to: "browser",
      kind: "redirect",
      label: "302 /account + Set-Cookie: sid",
      title: "The app creates a session and sets the cookie",
      explain: {
        new: "Login done. The app creates a [[session]] record on the server and gives the browser a long random ID in a cookie. The browser will send it automatically with every request.",
        engineer:
          "Generate a **new** session ID (do not reuse the pre-login one), store `{user_id, auth_time, amr, expires}` server-side, and set the cookie with `HttpOnly; Secure; SameSite=Lax` and the `__Host-` prefix.",
        security:
          "`HttpOnly` hides the cookie from JavaScript (XSS cannot read it). `Secure` keeps it off plain HTTP. `SameSite` stops most cross-site requests from carrying it ([[CSRF]]). A new ID prevents session fixation.",
      },
      checks: ["a new session ID is issued (the pre-login ID is discarded)", "cookie is HttpOnly, Secure, SameSite"],
      artefacts: [
        {
          kind: "http",
          label: "Response",
          value:
            "HTTP/1.1 302 Found\nLocation: /account\nSet-Cookie: __Host-sid=Xk2p9vQe7LwR4sTz1mNb8yHc; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=28800",
          fields: {
            "__Host-sid": "`__Host-` prefix: browser only accepts it from HTTPS, for the exact host, with Path=/.",
            Secure: "Only sent over HTTPS.",
            HttpOnly: "Not readable by JavaScript.",
            SameSite: "`Lax`: not sent on cross-site POSTs or sub-requests.",
            "Max-Age": "Absolute lifetime: 8 hours here. The server also enforces idle timeout.",
          },
        },
      ],
    },
    {
      id: "next",
      from: "browser",
      to: "app",
      kind: "request",
      label: "GET /account Cookie: sid",
      title: "Every following request carries the cookie",
      explain: {
        new: "The browser now sends the cookie automatically. The app looks up the session ID, finds the user, and shows the page. No password needed until the session ends.",
        engineer:
          "Server-side lookup of `sid`. Check idle and absolute timeouts. Logout must delete the server-side record, not only the cookie.",
      },
      checks: ["session ID exists on the server", "session not expired (idle and absolute timeout)"],
      artefacts: [{ kind: "http", label: "Request", value: "GET /account HTTP/1.1\nHost: app.example.com\nCookie: __Host-sid=Xk2p9vQe7LwR4sTz1mNb8yHc" }],
    },
  ],
  breaks: [
    {
      id: "session-fixation",
      title: "Keep the same session ID after login",
      change: "The app marks the existing (pre-login) session as logged in instead of issuing a new ID.",
      removeChecks: { session: ["a new session ID is issued (the pre-login ID is discarded)"] },
      extraActors: [{ id: "attacker", label: "Attacker", kind: "attacker" }],
      insert: [
        {
          after: "@start",
          steps: [
            {
              id: "atk-get-sid",
              from: "attacker",
              to: "app",
              kind: "request",
              label: "GET /login → sid=ATTACKER",
              title: "The attacker gets an anonymous session ID",
              attack: true,
              explain: {
                new: "The attacker visits the site and receives an anonymous session ID.",
                engineer: "Pre-login session `sid=ATTACKER` created by the app.",
              },
            },
            {
              id: "atk-plant",
              from: "attacker",
              to: "browser",
              kind: "request",
              label: "plants sid=ATTACKER",
              title: "The attacker plants it in the victim's browser",
              attack: true,
              explain: {
                new: "Using a sibling subdomain or an injection bug, the attacker sets that same cookie in the victim's browser.",
                engineer: "Cookie injection, e.g. from `evil.app.example.com` setting `Domain=app.example.com` (which the `__Host-` prefix would block).",
              },
            },
          ],
        },
        {
          after: "next",
          steps: [
            {
              id: "atk-ride",
              from: "attacker",
              to: "app",
              kind: "request",
              label: "GET /account Cookie: sid=ATTACKER",
              title: "The attacker uses the now-authenticated session",
              attack: true,
              explain: {
                new: "The victim logged in, and the app upgraded the session ID the attacker already knows. The attacker is now inside the victim's account.",
                engineer: "Same `sid`, now bound to the victim's user ID.",
              },
            },
          ],
        },
      ],
      outcome: "Session fixation: the attacker is logged in as the victim without knowing the password or the MFA code.",
      fix: "Always issue a new session ID when the privilege level changes (login, MFA, step-up) and use `__Host-` cookies so subdomains cannot set them.",
      refs: [{ label: "OWASP Session Management Cheat Sheet", url: "https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html" }],
    },
    {
      id: "no-rate-limit",
      title: "No rate limiting or MFA",
      change: "The login endpoint accepts unlimited attempts and the app does not require a second factor.",
      removeChecks: {
        submit: ["rate limit for this account and IP is not exceeded"],
        "mfa-submit": ["code matches the current (±1) time step", "code has not been used before", "MFA attempt limit not exceeded"],
      },
      extraActors: [{ id: "attacker", label: "Botnet", kind: "attacker" }],
      insert: [
        {
          after: "@start",
          steps: [
            {
              id: "atk-stuff",
              from: "attacker",
              to: "app",
              kind: "request",
              label: "POST /login × 1 000 000",
              title: "Credential stuffing",
              attack: true,
              explain: {
                new: "Attackers take millions of username/password pairs leaked from other websites and try them all. People reuse passwords, so some will work.",
                engineer: "Distributed low-and-slow attempts from many IPs; each account sees few failures, so only combined per-account and global signals detect it.",
              },
            },
          ],
        },
      ],
      outcome: "Every user who reused a leaked password is taken over, and nothing stops it.",
      fix: "MFA (ideally phishing-resistant), rate limits per account and per IP, breached-password checks at registration, and alerting on login failure spikes.",
      refs: [{ label: "NIST SP 800-63B", url: "https://pages.nist.gov/800-63-4/sp800-63b.html" }],
    },
  ],
  refs: [
    { label: "OWASP Authentication Cheat Sheet", url: "https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html" },
    { label: "RFC 6238 TOTP", url: "https://www.rfc-editor.org/rfc/rfc6238" },
  ],
};
