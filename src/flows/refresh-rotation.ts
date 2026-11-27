import type { Flow } from "../model";

export const refreshRotation: Flow = {
  id: "refresh-rotation",
  title: "Refresh tokens with rotation and reuse detection",
  category: "OAuth 2.0 & OpenID Connect",
  level: "intermediate",
  summary:
    "Access tokens are short-lived on purpose. When one expires, the app uses a [[refresh token]] to get a new one without sending the user through login again. Rotation means every refresh token works only **once**.",
  whereYouSeeIt:
    "Mobile apps that keep you logged in for weeks, single-page apps, any client that calls APIs for longer than a few minutes. Keycloak, Auth0 and Okta all have a \"refresh token rotation\" switch.",
  actors: [
    { id: "app", label: "Mobile app", kind: "app", role: "Public client" },
    { id: "idp", label: "Auth server", kind: "idp", role: "Authorization server" },
    { id: "api", label: "API", kind: "api" },
  ],
  steps: [
    {
      id: "expired",
      from: "app",
      to: "api",
      kind: "request",
      label: "GET /profile Bearer AT1 (expired)",
      title: "The access token has expired",
      explain: {
        new: "The app's access token is 5 minutes old and no longer accepted. This is normal and expected.",
        engineer: "The client can also refresh proactively based on `expires_in` instead of waiting for a 401.",
      },
      checks: ["exp is in the future"],
    },
    {
      id: "401",
      from: "api",
      to: "app",
      kind: "response",
      label: "401 invalid_token",
      title: "The API rejects it",
      explain: {
        new: "The API says \"this key has expired\".",
        engineer: "RFC 6750 §3: `WWW-Authenticate: Bearer error=\"invalid_token\", error_description=\"expired\"`.",
      },
      artefacts: [{ kind: "http", label: "Response", value: 'HTTP/1.1 401 Unauthorized\nWWW-Authenticate: Bearer error="invalid_token", error_description="The access token expired"' }],
    },
    {
      id: "refresh",
      from: "app",
      to: "idp",
      kind: "request",
      label: "POST /token grant_type=refresh_token RT1",
      title: "The app uses its refresh token",
      explain: {
        new: "The app sends its long-lived refresh token to the authorization server (never to the API) and asks for a new access token.",
        engineer: "`grant_type=refresh_token&refresh_token=RT1&client_id=mobile-app`. A public client has no secret, which is why rotation (or sender-constraining with [[DPoP]]) matters.",
      },
      artefacts: [
        {
          kind: "http",
          label: "Request",
          value:
            "POST /token HTTP/1.1\nHost: idp.example.com\nContent-Type: application/x-www-form-urlencoded\n\ngrant_type=refresh_token&refresh_token=RT1-9f8e7d&client_id=mobile-app",
        },
      ],
    },
    {
      id: "rotate",
      from: "idp",
      to: "idp",
      kind: "internal",
      label: "RT1 used → revoke, issue RT2",
      title: "The server checks and rotates the refresh token",
      explain: {
        new: "The server checks that the refresh token is genuine, belongs to this app, and that the user's login is still valid. Then it marks RT1 as **used** and creates RT2. Both belong to the same \"family\".",
        engineer:
          "Look up RT1: active, issued to this `client_id`, parent session not revoked, user still enabled, absolute lifetime not exceeded. Mark RT1 consumed, issue RT2 in the same token family.",
        security:
          "If a consumed refresh token is ever presented again, someone has a copy. The server revokes the **whole family**, logging out both the attacker and the user (RFC 9700 §4.14.2).",
      },
      checks: [
        "refresh token exists and was issued to this client",
        "refresh token has not been used before (rotation)",
        "user session and account are still active",
      ],
    },
    {
      id: "new-tokens",
      from: "idp",
      to: "app",
      kind: "response",
      label: "200 {AT2, RT2}",
      title: "New tokens",
      explain: {
        new: "The app gets a fresh access token and a **new** refresh token. It must throw away RT1.",
        engineer: "Store RT2 in secure platform storage (Keychain / Android Keystore). Scopes can be narrowed but never widened on refresh.",
      },
      artefacts: [
        {
          kind: "json",
          label: "Response body",
          value: JSON.stringify({ token_type: "Bearer", access_token: "AT2-…", expires_in: 300, refresh_token: "RT2-4c3b2a" }, null, 2),
        },
      ],
    },
    {
      id: "retry",
      from: "app",
      to: "api",
      kind: "request",
      label: "GET /profile Bearer AT2",
      title: "The app retries the call",
      explain: { new: "Works again. The user noticed nothing.", engineer: "Retry once; if it fails again, send the user through login." },
      checks: ["exp is in the future"],
    },
  ],
  breaks: [
    {
      id: "no-rotation",
      title: "Turn off rotation",
      change: "The server lets the same refresh token be used again and again for 90 days.",
      removeChecks: { rotate: ["refresh token has not been used before (rotation)"] },
      extraActors: [{ id: "attacker", label: "Attacker", kind: "attacker" }],
      insert: [
        {
          after: "new-tokens",
          steps: [
            {
              id: "atk-refresh",
              from: "attacker",
              to: "idp",
              kind: "request",
              label: "POST /token refresh_token=RT1 (stolen)",
              title: "A stolen refresh token keeps working",
              attack: true,
              explain: {
                new: "The attacker copied RT1 earlier (from a backup, a log file, malware on the phone). Without rotation it still works, and keeps working for months.",
                engineer: "RT1 is still valid; the server issues a new access token to the attacker. Nothing links this use to the earlier legitimate one.",
              },
            },
          ],
        },
      ],
      outcome: "Long-term, silent account access. Changing the password may not even stop it if the server does not revoke refresh tokens on password change.",
      fix: "Rotate refresh tokens and revoke the family on reuse; or sender-constrain them with DPoP / mTLS. Also revoke them on logout, password change and account disable.",
      refs: [{ label: "RFC 9700 §4.14", url: "https://www.rfc-editor.org/rfc/rfc9700#section-4.14" }],
    },
  ],
  refs: [{ label: "RFC 6749 §6 (refreshing)", url: "https://www.rfc-editor.org/rfc/rfc6749#section-6" }],
};
