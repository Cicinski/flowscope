import type { Flow } from "../model";
import { sampleJwt, T0 } from "../lib/encode";

export const LOW_TOKEN = sampleJwt(
  { alg: "RS256", typ: "at+jwt", kid: "idp-2026-11" },
  {
    iss: "https://idp.example.com",
    sub: "u-7d2f91",
    client_id: "bank-web",
    aud: "https://payments.example.com",
    scope: "payments:create",
    acr: "urn:bank:loa:1",
    amr: ["pwd"],
    auth_time: T0 - 3 * 3600,
    iat: T0,
    exp: T0 + 300,
    jti: "a7c0e2f9-41b6-4d38-95e0-3b6f1c8d2a47",
  },
);

export const HIGH_TOKEN = sampleJwt(
  { alg: "RS256", typ: "at+jwt", kid: "idp-2026-11" },
  {
    iss: "https://idp.example.com",
    sub: "u-7d2f91",
    client_id: "bank-web",
    aud: "https://payments.example.com",
    scope: "payments:create",
    acr: "urn:bank:loa:2",
    amr: ["pwd", "hwk"],
    auth_time: T0 + 40,
    iat: T0 + 45,
    exp: T0 + 45 + 300,
    jti: "3e9b5d71-0c24-4f8a-b6e3-92d1a0c7f5b8",
  },
);

const TOKEN_FIELDS = {
  iss: "Issuer.",
  sub: "Jane.",
  client_id: "The bank's web app.",
  aud: "Payments API.",
  scope: "May create payments, in principle.",
  iat: "Issued at.",
  exp: "Expiry.",
  jti: "Token ID.",
  alg: "Signature algorithm.",
  typ: "`at+jwt`: an access token.",
  kid: "Signing key ID.",
};

export const stepUp: Flow = {
  id: "step-up",
  title: "Step-up authentication (RFC 9470)",
  category: "Advanced OAuth",
  level: "advanced",
  summary:
    "A password was enough to view balances, but not to send 25,000 EUR. The **API** tells the app exactly how strong and how recent the login must be, and the app sends the user back to the IdP to prove more. Assurance becomes a per-request decision, not a login-time one.",
  whereYouSeeIt:
    "Large payments and new payees in online banking, changing an email or password, admin consoles, Entra ID Conditional Access authentication contexts, Okta and Auth0 step-up policies. Project 03 implements this with Keycloak.",
  actors: [
    { id: "user", label: "Jane", kind: "user" },
    { id: "browser", label: "Browser", kind: "browser" },
    { id: "app", label: "Bank web app", kind: "app", role: "Client (BFF)" },
    { id: "idp", label: "Auth server", kind: "idp", role: "Authorization server" },
    { id: "api", label: "Payments API", kind: "api", role: "Resource server" },
  ],
  steps: [
    {
      id: "transfer",
      from: "browser",
      to: "app",
      kind: "request",
      label: "POST /transfer 25,000 EUR",
      title: "Jane sends a large transfer",
      explain: {
        new: "Jane logged in with her password this morning to check her balance. Now she wants to send 25,000 EUR.",
        engineer: "The app ([[BFF]]) holds an access token from the morning login: password only, three hours old.",
      },
    },
    {
      id: "call-1",
      from: "app",
      to: "api",
      kind: "request",
      label: "POST /payments Bearer <acr=loa:1>",
      title: "The app calls the Payments API with the token it has",
      explain: {
        new: "The app tries the payment with the token it already has.",
        engineer: "The token is valid and has the right scope. Whether it is **strong enough** is the API's call.",
      },
      artefacts: [
        {
          kind: "jwt",
          label: "Current access token (decoded)",
          value: LOW_TOKEN,
          fields: {
            ...TOKEN_FIELDS,
            acr: "Authentication context class: level 1 (password only).",
            amr: "Methods used: password.",
            auth_time: "When Jane actually authenticated: 3 hours ago. Refresh tokens kept the access token fresh, but not the login.",
          },
        },
      ],
    },
    {
      id: "policy",
      from: "api",
      to: "api",
      kind: "internal",
      label: "amount > 10,000 → needs loa:2 within 5 min",
      title: "The API applies its assurance policy",
      explain: {
        new: "The Payments API has a rule: above 10,000 EUR, the customer must have used a second factor in the last five minutes. This token does not meet it.",
        engineer: "Policy (often in a [[PDP]] such as OPA) uses the token's `acr` and `auth_time` plus the request (amount, new payee).",
      },
      checks: [
        "token signature, aud and exp valid",
        "scope includes payments:create",
        "acr is urn:bank:loa:2 or higher for amounts over 10,000 EUR",
        "auth_time within the last 5 minutes for amounts over 10,000 EUR",
      ],
    },
    {
      id: "challenge",
      from: "api",
      to: "app",
      kind: "response",
      label: "401 insufficient_user_authentication",
      title: "The API says exactly what it needs",
      explain: {
        new: "The API does not just say \"no\". It says: \"come back with a level-2 login that is at most five minutes old\".",
        engineer: "RFC 9470: `WWW-Authenticate` with `error=\"insufficient_user_authentication\"`, `acr_values` and/or `max_age`.",
      },
      artefacts: [
        {
          kind: "http",
          label: "Response",
          value:
            'HTTP/1.1 401 Unauthorized\nWWW-Authenticate: Bearer error="insufficient_user_authentication",\n  error_description="A second factor is required for this amount",\n  acr_values="urn:bank:loa:2", max_age=300',
        },
      ],
    },
    {
      id: "redirect",
      from: "app",
      to: "browser",
      kind: "redirect",
      label: "302 → /authorize?…&acr_values=loa:2&max_age=300",
      title: "The app sends Jane back to the IdP, asking for more",
      explain: {
        new: "The app passes the API's demand on to the identity provider: a new login, with a second factor.",
        engineer: "A normal authorization request (with PKCE and state) plus `acr_values` and `max_age` copied from the challenge.",
      },
      artefacts: [
        {
          kind: "url",
          label: "Location header",
          value:
            "https://idp.example.com/authorize?response_type=code&client_id=bank-web&redirect_uri=https%3A%2F%2Fbank.example.com%2Fcb&scope=openid%20payments%3Acreate&state=Qm9yZWQ7&code_challenge=W8b3pK0Zq7m1F2vX9cJ4dT6sE5aR3yH8uN0lG1oB2iQ&code_challenge_method=S256&acr_values=urn%3Abank%3Aloa%3A2&max_age=300",
          fields: {
            response_type: "Authorization code flow.",
            client_id: "The bank web app.",
            redirect_uri: "Registered callback.",
            scope: "The same permission as before.",
            state: "CSRF protection.",
            code_challenge: "PKCE challenge for this new request.",
            code_challenge_method: "S256.",
            acr_values: "Requested assurance level: from the API's challenge.",
            max_age: "Jane must have authenticated within the last 300 seconds, even if she has a session.",
          },
        },
      ],
    },
    {
      id: "idp-decide",
      from: "browser",
      to: "idp",
      kind: "request",
      label: "GET /authorize (session: password only)",
      title: "The IdP sees Jane's session is not enough",
      explain: {
        new: "The IdP knows Jane. But her session is password-only and three hours old, so it asks for her passkey.",
        engineer: "Session `acr` < requested and `auth_time` older than `max_age`: re-authenticate with an authenticator that satisfies loa:2.",
      },
    },
    {
      id: "passkey",
      from: "user",
      to: "browser",
      kind: "human",
      label: "confirms with passkey (fingerprint)",
      title: "Jane confirms with her passkey",
      explain: {
        new: "Jane touches the fingerprint sensor. Her [[passkey]] signs the IdP's challenge.",
        engineer: "WebAuthn assertion with user verification; `amr` gains `hwk`.",
      },
    },
    {
      id: "code",
      from: "idp",
      to: "browser",
      kind: "redirect",
      label: "302 → app /cb?code&state",
      title: "The IdP returns a new code",
      explain: {
        new: "Back to the bank app with a fresh one-time code.",
        engineer: "The session is upgraded to loa:2 with a new `auth_time`.",
      },
    },
    {
      id: "callback",
      from: "browser",
      to: "app",
      kind: "request",
      label: "GET /cb?code=…&state=…",
      title: "The app receives the code",
      explain: {
        new: "The app checks this is the login it started.",
        engineer: "Check `state`, then redeem the code with the PKCE verifier.",
      },
      checks: ["state matches the session"],
    },
    {
      id: "token",
      from: "app",
      to: "idp",
      kind: "request",
      label: "POST /token code + code_verifier",
      title: "The app gets a stronger token",
      explain: {
        new: "The app exchanges the code for a new access token.",
        engineer: "Standard authorization code grant.",
      },
    },
    {
      id: "token-response",
      from: "idp",
      to: "app",
      kind: "response",
      label: "200 {access_token acr=loa:2}",
      title: "The new token records the stronger, fresh login",
      explain: {
        new: "The new token says: second factor used, 5 seconds ago.",
        engineer: "Also check the ID token's `acr`: the IdP may not honour `acr_values` (it is a request, not a guarantee).",
      },
      artefacts: [
        {
          kind: "jwt",
          label: "New access token (decoded)",
          value: HIGH_TOKEN,
          fields: {
            ...TOKEN_FIELDS,
            acr: "Level 2: a phishing-resistant second factor.",
            amr: "Password + hardware-backed key (the passkey).",
            auth_time: "Seconds ago.",
          },
        },
      ],
    },
    {
      id: "call-2",
      from: "app",
      to: "api",
      kind: "request",
      label: "POST /payments Bearer <acr=loa:2>",
      title: "The app retries the payment",
      explain: {
        new: "Same request as before, but now with the stronger token.",
        engineer: "The API runs the same policy; now it passes.",
      },
      checks: ["acr meets loa:2", "auth_time within 5 minutes"],
    },
    {
      id: "done",
      from: "api",
      to: "app",
      kind: "response",
      label: "201 payment created",
      title: "The payment goes through",
      explain: {
        new: "Jane's transfer is sent. Small payments next week will not ask for her fingerprint again; large ones will.",
        engineer: "Log `acr`, `amr` and `auth_time` with the payment: auditors ask how each high-value payment was authenticated.",
      },
    },
  ],
  breaks: [
    {
      id: "ui-only-step-up",
      title: "Step-up only enforced in the user interface",
      change: "The web app asks for a fingerprint before big payments, but the Payments API itself does not check `acr` or `auth_time`.",
      removeChecks: {
        policy: ["acr is urn:bank:loa:2 or higher for amounts over 10,000 EUR", "auth_time within the last 5 minutes for amounts over 10,000 EUR"],
      },
      extraActors: [{ id: "attacker", label: "Attacker", role: "Stole a loa:1 token", kind: "attacker" }],
      insert: [
        {
          after: "done",
          steps: [
            {
              id: "atk-steal",
              from: "attacker",
              to: "attacker",
              kind: "internal",
              label: "token from phished password session",
              title: "The attacker has a password-level token",
              explain: {
                new: "The attacker phished Jane's password (no passkey needed for that) and has a password-level token.",
                engineer: "A valid `acr=loa:1` token for the Payments API.",
              },
            },
            {
              id: "atk-pay",
              from: "attacker",
              to: "api",
              kind: "request",
              label: "POST /payments 25,000 EUR Bearer <acr=loa:1>",
              title: "The attacker skips the app and calls the API directly",
              explain: {
                new: "The fingerprint prompt only lived in the web app. The attacker calls the API directly, and the API accepts the payment.",
                engineer: "Client-side enforcement is not enforcement. The resource server must make the assurance decision.",
              },
            },
          ],
        },
      ],
      outcome: "The second factor protects nothing: an attacker with just a password moves large sums. This is a classic finding in banking penetration tests.",
      fix: "Enforce `acr` and `auth_time` at the API (or gateway), return the RFC 9470 challenge, and test it by calling the API directly with a low-assurance token.",
      refs: [{ label: "RFC 9470 §3 (authentication requirements challenge)", url: "https://www.rfc-editor.org/rfc/rfc9470#section-3" }],
    },
  ],
  refs: [
    { label: "RFC 9470 (OAuth 2.0 Step Up Authentication Challenge)", url: "https://www.rfc-editor.org/rfc/rfc9470" },
    { label: "OIDC Core §3.1.2.1 (acr_values, max_age)", url: "https://openid.net/specs/openid-connect-core-1_0.html#AuthRequest" },
  ],
};
