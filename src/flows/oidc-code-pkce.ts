import type { Flow } from "../model";
import { sampleJwt, T0 } from "../lib/encode";

export const PKCE_VERIFIER = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk";
export const PKCE_CHALLENGE = "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM";
const STATE = "af0ifjsldkj";
const NONCE = "n-0S6_WzA2Mj";
const CODE = "SplxlOBeZQQYbYS6WxSbIA";

const authorizeUrl =
  "https://idp.example.com/authorize?response_type=code&client_id=webshop&redirect_uri=https%3A%2F%2Fshop.example.com%2Fcallback" +
  `&scope=openid%20profile%20email&state=${STATE}&nonce=${NONCE}&code_challenge=${PKCE_CHALLENGE}&code_challenge_method=S256`;

export const ID_TOKEN = sampleJwt(
  { alg: "RS256", typ: "JWT", kid: "idp-2026-11" },
  {
    iss: "https://idp.example.com",
    sub: "248289761001",
    aud: "webshop",
    exp: T0 + 300,
    iat: T0,
    auth_time: T0 - 20,
    nonce: NONCE,
    acr: "urn:example:acr:mfa",
    amr: ["pwd", "otp"],
    name: "Jane Doe",
    email: "jane.doe@example.com",
    email_verified: true,
  },
);

export const ACCESS_TOKEN = sampleJwt(
  { alg: "RS256", typ: "at+jwt", kid: "idp-2026-11" },
  {
    iss: "https://idp.example.com",
    sub: "248289761001",
    aud: "https://api.shop.example.com",
    client_id: "webshop",
    scope: "openid profile email orders:read",
    exp: T0 + 300,
    iat: T0,
    jti: "c1a8b3e0-7f2d-4a51-9a64-2b1f0c7e9d11",
  },
);

export const oidcCodePkce: Flow = {
  id: "oidc-code-pkce",
  title: "OpenID Connect login (authorization code + PKCE)",
  category: "OAuth 2.0 & OpenID Connect",
  level: "intermediate",
  summary:
    "The standard way a web app lets users log in with an external [[identity provider]] and get tokens to call APIs. The browser only ever carries a short-lived **code**; the tokens travel on a direct back-channel call.",
  whereYouSeeIt:
    "\"Log in with Google / Microsoft / your company account\", Keycloak, Okta, Entra ID, Auth0. This is the default flow for every new web, mobile and single-page app.",
  actors: [
    { id: "browser", label: "Browser", kind: "browser", role: "User agent" },
    { id: "app", label: "Web shop backend", kind: "app", role: "Client / Relying Party" },
    { id: "idp", label: "Identity provider", kind: "idp", role: "Authorization server / OpenID Provider" },
    { id: "api", label: "Orders API", kind: "api", role: "Resource server" },
  ],
  steps: [
    {
      id: "start",
      from: "browser",
      to: "app",
      kind: "request",
      label: "GET /orders (no session)",
      title: "The user opens a protected page",
      explain: {
        new: "The user clicks **My orders**. The web shop looks for a [[session]] cookie, finds none, and realises it does not know who this is yet.",
        engineer:
          "No valid session cookie on the request, so the app starts an OIDC authorization code flow instead of returning the page. It remembers the original URL so it can return the user there afterwards.",
      },
      artefacts: [
        {
          kind: "http",
          label: "Request",
          value: "GET /orders HTTP/1.1\nHost: shop.example.com\nAccept: text/html",
        },
      ],
    },
    {
      id: "prepare",
      from: "app",
      to: "app",
      kind: "internal",
      label: "create state, nonce, PKCE",
      title: "The app prepares three one-time secrets",
      explain: {
        new: "Before sending the user away, the app writes down three random values and keeps them in its own memory. When the user comes back, it will use them to check that the answer really belongs to *this* login attempt.",
        engineer:
          "`state`: random, bound to the browser session, returned unchanged on the callback ([[CSRF]] protection). `nonce`: random, the IdP copies it into the ID token (replay protection). `code_verifier`: 43–128 random characters; `code_challenge = BASE64URL(SHA256(code_verifier))` ([[PKCE]], RFC 7636). All three are stored server-side in a pre-login session.",
        security:
          "These values are what stop an attacker from injecting their own authorization response into the victim's browser (login CSRF) or redeeming a stolen code. They must be unpredictable and single-use.",
      },
      checks: [],
      artefacts: [
        {
          kind: "json",
          label: "Stored in the pre-login session (server side)",
          value: JSON.stringify(
            { state: STATE, nonce: NONCE, code_verifier: PKCE_VERIFIER, return_to: "/orders" },
            null,
            2,
          ),
          fields: {
            state: "Compared with the `state` that comes back on the callback.",
            nonce: "Compared with the `nonce` claim inside the ID token.",
            code_verifier: "The secret half of PKCE. Never leaves the backend until the token request.",
            return_to: "Where to send the user after login.",
          },
        },
        {
          kind: "text",
          label: "PKCE: how the challenge is derived",
          value: `code_verifier  = ${PKCE_VERIFIER}\ncode_challenge = BASE64URL( SHA-256( code_verifier ) )\n               = ${PKCE_CHALLENGE}`,
        },
      ],
      refs: [{ label: "RFC 7636 §4.1–4.2", url: "https://www.rfc-editor.org/rfc/rfc7636#section-4.1" }],
    },
    {
      id: "redirect-authorize",
      from: "app",
      to: "browser",
      kind: "redirect",
      label: "302 → IdP /authorize",
      title: "The app sends the browser to the identity provider",
      explain: {
        new: "The app answers with a [[redirect]]: \"go to the identity provider and come back with proof\". The request is in the URL, so the user could read it: that is why it contains no secrets, only the *challenge* (a fingerprint of the verifier).",
        engineer:
          "Front-channel authorization request (RFC 6749 §4.1.1, OIDC Core §3.1.2.1). `response_type=code` asks for an authorization code, `scope=openid` makes it OIDC, `redirect_uri` must exactly match a registered value.",
        security:
          "Anything in this URL can leak via browser history, logs and Referer headers. With [[PAR]] (FAPI 2.0) the parameters are pushed over the back channel first and only a `request_uri` handle goes through the browser.",
      },
      artefacts: [
        {
          kind: "url",
          label: "Location header",
          value: authorizeUrl,
          fields: {
            response_type: "`code` = authorization code flow. (`token` would be the deprecated implicit flow.)",
            client_id: "Which registered application is asking.",
            redirect_uri: "Where the IdP sends the user back. Must match the registration exactly, character for character.",
            scope: "What is requested. `openid` turns OAuth into OpenID Connect and produces an ID token.",
            state: "Random value the app will check on return ([[CSRF]] protection).",
            nonce: "Random value the IdP puts in the ID token (replay protection).",
            code_challenge: "SHA-256 fingerprint of the secret `code_verifier` ([[PKCE]]).",
            code_challenge_method: "`S256` = SHA-256. `plain` exists but must not be used.",
          },
        },
      ],
    },
    {
      id: "authorize",
      from: "browser",
      to: "idp",
      kind: "request",
      label: "GET /authorize?...",
      title: "The browser arrives at the identity provider",
      explain: {
        new: "The identity provider receives the request and first checks that it comes from an app it knows, and that it will send the user back to an address it trusts.",
        engineer:
          "The authorization server validates the request **before** showing any login page. An unknown `client_id` or a mismatched `redirect_uri` must produce an error page at the IdP, never a redirect.",
        security:
          "If `redirect_uri` were only prefix-matched, an attacker could register `https://shop.example.com.evil.io/` or use an open redirect on the shop and receive the victim's code. RFC 9700 requires exact string matching.",
      },
      checks: [
        "client_id is a registered client",
        "redirect_uri exactly matches a registered URI",
        "response_type and scope are allowed for this client",
        "code_challenge is present (PKCE required)",
      ],
      refs: [{ label: "RFC 9700 §2.1 (redirect URIs)", url: "https://www.rfc-editor.org/rfc/rfc9700#section-2.1" }],
    },
    {
      id: "login",
      from: "browser",
      to: "idp",
      kind: "request",
      label: "POST /login (password + MFA)",
      title: "The user authenticates at the identity provider",
      explain: {
        new: "The user types their password (and, for example, a code from an authenticator app) **on the identity provider's page**, not on the web shop. The shop never sees the password.",
        engineer:
          "The IdP authenticates the user however it is configured (password + [[MFA]], [[passkey]], an upstream federation). It may ask for consent to the requested scopes. It records `auth_time`, `acr` and `amr` for the ID token.",
        security:
          "This separation is the whole point of federation: one place holds credentials, enforces MFA and detects attacks. Apps that ask for the user's IdP password (the deprecated password grant) break this.",
      },
      checks: ["password hash matches", "second factor is valid", "account is enabled and not locked"],
    },
    {
      id: "redirect-callback",
      from: "idp",
      to: "browser",
      kind: "redirect",
      label: "302 → /callback?code&state",
      title: "The IdP sends the browser back with a one-time code",
      explain: {
        new: "The identity provider sends the user back to the shop with a short-lived **authorization code**: a claim ticket, not the tokens themselves. It also echoes the `state` value unchanged.",
        engineer:
          "Authorization response (RFC 6749 §4.1.2). The code is single-use, short-lived (typically ≤ 60 s) and bound by the IdP to `client_id`, `redirect_uri` and the `code_challenge`.",
        security:
          "The code passes through the browser, so it may leak (history, logs, malicious extensions, mobile custom-scheme hijacking). PKCE makes a leaked code useless without the verifier.",
      },
      artefacts: [
        {
          kind: "url",
          label: "Location header",
          value: `https://shop.example.com/callback?code=${CODE}&state=${STATE}&iss=https%3A%2F%2Fidp.example.com`,
          fields: {
            code: "One-time authorization code, valid for seconds.",
            state: "The exact value the app sent. The app checks it next.",
            iss: "Which IdP issued the response (RFC 9207). Stops mix-up attacks when an app trusts several IdPs.",
          },
        },
      ],
    },
    {
      id: "callback",
      from: "browser",
      to: "app",
      kind: "request",
      label: "GET /callback?code&state",
      title: "The app checks the callback",
      explain: {
        new: "Back at the shop, the app compares the `state` in the URL with the one it stored. If they differ, someone else started this login, and the app stops.",
        engineer:
          "Look up the pre-login session by cookie, compare `state` in constant time, check `iss` is the expected IdP, then delete the stored `state` so the response cannot be replayed.",
        security:
          "Without this check an attacker can send the victim a link with the **attacker's** code. The victim ends up logged in as the attacker and might save a card or address into the attacker's account (login CSRF). See *Break it*.",
      },
      checks: ["state matches the value stored in the session", "iss is the expected identity provider"],
    },
    {
      id: "token-request",
      from: "app",
      to: "idp",
      kind: "request",
      label: "POST /token (code + verifier)",
      title: "Back channel: the app exchanges the code for tokens",
      explain: {
        new: "Now the shop's **server** calls the identity provider directly (no browser involved) and swaps the claim ticket for tokens. It proves two things: who it is (client authentication) and that it started this login (the PKCE verifier).",
        engineer:
          "`grant_type=authorization_code`, the `code`, the same `redirect_uri`, and the `code_verifier`. A confidential client also authenticates, here with `client_secret_basic`; `private_key_jwt` or mTLS are stronger.",
        security:
          "This is a server-to-server TLS call, so the tokens are never exposed to the browser. That is the main reason the implicit flow (tokens in the URL fragment) is deprecated.",
      },
      artefacts: [
        {
          kind: "http",
          label: "Request",
          value:
            "POST /token HTTP/1.1\nHost: idp.example.com\nAuthorization: Basic d2Vic2hvcDpzM2NyM3QtZnJvbS12YXVsdA==\nContent-Type: application/x-www-form-urlencoded\n\n" +
            `grant_type=authorization_code&code=${CODE}&redirect_uri=https%3A%2F%2Fshop.example.com%2Fcallback&code_verifier=${PKCE_VERIFIER}`,
        },
      ],
    },
    {
      id: "token-validate",
      from: "idp",
      to: "idp",
      kind: "internal",
      label: "check code + PKCE",
      title: "The IdP verifies the code and the PKCE proof",
      explain: {
        new: "The identity provider checks the claim ticket: is it real, unused, not expired, issued to this app? Then it hashes the verifier and checks the result matches the challenge it saw at the start. Only the app that started the login knows the verifier.",
        engineer:
          "Per RFC 6749 §4.1.3 and RFC 7636 §4.6: authenticate the client, look up the code, check it is bound to this `client_id` and `redirect_uri`, compute `BASE64URL(SHA256(code_verifier))` and compare with the stored `code_challenge`. Mark the code used; if a code is presented twice, revoke tokens already issued for it.",
      },
      checks: [
        "client authentication is valid",
        "code exists, is unused and not expired",
        "code was issued to this client_id and redirect_uri",
        "SHA256(code_verifier) equals the stored code_challenge",
      ],
      artefacts: [
        {
          kind: "text",
          label: "PKCE check",
          value: `BASE64URL(SHA-256("${PKCE_VERIFIER}"))\n= ${PKCE_CHALLENGE}   ✓ matches code_challenge from /authorize`,
        },
      ],
    },
    {
      id: "token-response",
      from: "idp",
      to: "app",
      kind: "response",
      label: "200 {id_token, access_token, refresh_token}",
      title: "The IdP returns the tokens",
      explain: {
        new: "The app receives an **ID token** (who the user is, for the app itself), an **access token** (a key for calling APIs), and usually a **refresh token** (to get new access tokens later without bothering the user).",
        engineer:
          "`id_token` is always a [[JWT]] signed by the IdP. The access token may be a JWT (RFC 9068 `at+jwt`) or an opaque string; the client must treat it as opaque either way. `expires_in` is the access token lifetime in seconds.",
        security:
          "The ID token is for the client only, never send it to an API as a bearer token. The access token is for the API only: the client should not parse it to make decisions.",
      },
      artefacts: [
        {
          kind: "json",
          label: "Response body",
          value: JSON.stringify(
            {
              token_type: "Bearer",
              expires_in: 300,
              access_token: ACCESS_TOKEN,
              id_token: ID_TOKEN,
              refresh_token: "8xLOxBtZp8.rotating.opaque",
              scope: "openid profile email orders:read",
            },
            null,
            2,
          ),
        },
        {
          kind: "jwt",
          label: "ID token (decoded)",
          value: ID_TOKEN,
          fields: {
            alg: "Signature algorithm. The app accepts only what it expects (here RS256). Never `none`.",
            kid: "Which key in the IdP's [[JWKS]] signed this token.",
            typ: "`JWT`: a generic token type. Access tokens use `at+jwt` so the two cannot be mixed up.",
            iss: "Issuer. Must exactly equal the IdP the app talked to.",
            sub: "Stable, unique user identifier at this IdP. Use this (with `iss`) as the user key, never the email.",
            aud: "Audience: the client_id this token is for. Must contain the app's own client_id.",
            exp: "Expiry (Unix time). Reject after this.",
            iat: "Issued at (Unix time).",
            auth_time: "When the user actually authenticated. Used for max-age and step-up decisions.",
            nonce: "Must equal the nonce the app stored before the redirect.",
            acr: "Authentication context class: how strong the login was.",
            amr: "Authentication methods used: here password + one-time code.",
            name: "Profile claim (from scope `profile`).",
            email: "From scope `email`. Do not use as an identifier: it can change and be reassigned.",
            email_verified: "Whether the IdP verified the email address.",
          },
        },
      ],
    },
    {
      id: "id-token-validate",
      from: "app",
      to: "app",
      kind: "internal",
      label: "validate ID token, create session",
      title: "The app validates the ID token and logs the user in",
      explain: {
        new: "The app checks the ID token is genuine (signed by the identity provider), meant for this app, fresh, and tied to this login. Only then does it create its own [[session]] for the user.",
        engineer:
          "OIDC Core §3.1.3.7: verify the signature with the IdP's key from the [[JWKS]] (matched by `kid`, algorithm pinned), then `iss`, `aud`, `exp`, `iat`, `nonce`. Map `iss`+`sub` to the local user. Rotate the session ID and drop the pre-login state.",
        security:
          "Skipping signature checks, accepting `alg: none`, or forgetting `aud` lets an attacker present a token issued for another app (or forged entirely). Using `email` instead of `sub` as the key enables account takeover across IdPs.",
      },
      checks: [
        "signature is valid with the IdP's published key (alg pinned)",
        "iss equals the expected issuer",
        "aud contains our client_id",
        "exp is in the future",
        "nonce equals the stored nonce",
      ],
    },
    {
      id: "session-cookie",
      from: "app",
      to: "browser",
      kind: "redirect",
      label: "302 /orders + Set-Cookie",
      title: "The user is logged in to the app",
      explain: {
        new: "The shop sets its own session cookie and sends the user to the page they wanted in the first place. From now on the browser shows this cookie, and the tokens stay on the server.",
        engineer:
          "This is the [[BFF]] pattern: tokens live server-side; the browser only gets an opaque, `HttpOnly`, `Secure`, `SameSite` session cookie.",
        security:
          "Keeping tokens out of JavaScript means an XSS bug cannot steal them directly. Single-page apps that hold tokens in `localStorage` are exposed to this.",
      },
      artefacts: [
        {
          kind: "http",
          label: "Response",
          value:
            "HTTP/1.1 302 Found\nLocation: /orders\nSet-Cookie: __Host-sid=k3n9...; Path=/; Secure; HttpOnly; SameSite=Lax",
        },
      ],
    },
    {
      id: "api-call",
      from: "app",
      to: "api",
      kind: "request",
      label: "GET /orders Bearer <access token>",
      title: "The app calls the API with the access token",
      explain: {
        new: "To show the orders, the shop's backend calls the Orders API and shows the access token, like a key card. The API checks the card itself; it does not trust the shop just because it asked.",
        engineer:
          "`Authorization: Bearer <access_token>` (RFC 6750). The API validates signature, `iss`, `aud` (its own identifier), `exp` and the `orders:read` scope, then applies its own object-level rules. See the *API authorization* flow for that part in detail.",
        security:
          "A plain bearer token works for whoever holds it. High-assurance APIs (banking, FAPI 2.0) bind tokens to the client's key with [[DPoP]] or mTLS so a stolen token is useless.",
      },
      checks: ["token signature, iss, aud, exp", "scope includes orders:read", "user may see these orders"],
      artefacts: [
        {
          kind: "jwt",
          label: "Access token (decoded, as the API sees it)",
          value: ACCESS_TOKEN,
          fields: {
            typ: "`at+jwt` marks it as an access token (RFC 9068), so it cannot be confused with an ID token.",
            aud: "The API this token is for. The Orders API rejects tokens for other audiences.",
            client_id: "Which app obtained the token.",
            scope: "What the token allows. The API checks for `orders:read`.",
            jti: "Unique token ID, useful for revocation and audit.",
            sub: "The user on whose behalf the app is calling.",
            iss: "Issuer.",
            exp: "Expiry: 5 minutes. Short lifetimes limit the damage of a leak.",
            iat: "Issued at.",
            alg: "Signature algorithm.",
            kid: "Signing key ID.",
          },
        },
      ],
    },
  ],
  breaks: [
    {
      id: "no-state",
      title: "Skip the state check",
      change: "The app ignores `state` on the callback.",
      removeChecks: { callback: ["state matches the value stored in the session"] },
      extraActors: [{ id: "attacker", label: "Attacker", kind: "attacker" }],
      insert: [
        {
          after: "@start",
          steps: [
            {
              id: "atk-own-code",
              from: "attacker",
              to: "idp",
              kind: "request",
              label: "logs in as attacker, stops at callback",
              title: "The attacker gets a valid code for their own account",
              attack: true,
              explain: {
                new: "The attacker logs in to the shop with **their own** account but does not follow the final redirect. They keep the callback URL with their code.",
                engineer: "Attacker obtains `https://shop.example.com/callback?code=ATTACKER_CODE&state=...` and does not redeem it.",
              },
            },
            {
              id: "atk-send-link",
              from: "attacker",
              to: "browser",
              kind: "request",
              label: "victim opens callback?code=ATTACKER_CODE",
              title: "The victim's browser is tricked into the attacker's callback",
              attack: true,
              explain: {
                new: "The attacker hides that URL in an image tag or a link on a web page. The victim's browser loads it, and the shop, which no longer checks `state`, accepts it.",
                engineer:
                  "Cross-site request to `/callback` with the attacker's code. The app redeems it and creates a session for the attacker's `sub` in the victim's browser.",
              },
            },
          ],
        },
      ],
      outcome:
        "The victim is silently logged in to the **attacker's** account. Anything they enter (card details, address, uploaded documents) goes into an account the attacker controls. This is login CSRF.",
      fix: "Generate an unpredictable `state` per login, bind it to the browser session, compare it on the callback and delete it after use. PKCE also prevents this if the verifier is bound to the session.",
      refs: [{ label: "RFC 9700 §4.7 (CSRF)", url: "https://www.rfc-editor.org/rfc/rfc9700#section-4.7" }],
    },
    {
      id: "no-pkce",
      title: "Drop PKCE (public client)",
      change:
        "The app is a mobile app (public client, no secret) and does not send `code_challenge`; the IdP does not require it.",
      removeChecks: {
        authorize: ["code_challenge is present (PKCE required)"],
        "token-validate": ["SHA256(code_verifier) equals the stored code_challenge", "client authentication is valid"],
      },
      extraActors: [{ id: "attacker", label: "Malicious app", kind: "attacker" }],
      insert: [
        {
          after: "redirect-callback",
          steps: [
            {
              id: "atk-intercept",
              from: "browser",
              to: "attacker",
              kind: "redirect",
              label: "code delivered to malicious app",
              title: "A malicious app intercepts the code",
              attack: true,
              explain: {
                new: "On a phone, another app can register the same link scheme (`shop://callback`). The operating system hands the code to the wrong app.",
                engineer:
                  "Authorization code interception via custom URI scheme collision (RFC 7636 §1). Leaks via logs, Referer or proxies work the same way on the web.",
              },
            },
            {
              id: "atk-redeem",
              from: "attacker",
              to: "idp",
              kind: "request",
              label: "POST /token code=stolen",
              title: "The attacker redeems the stolen code",
              attack: true,
              explain: {
                new: "With no PKCE and no client secret, the code alone is enough. The identity provider cannot tell the attacker from the real app.",
                engineer: "Public client: no client authentication. Without a `code_verifier` requirement, the token endpoint issues tokens to whoever presents the code first.",
              },
            },
          ],
        },
      ],
      outcome: "The attacker receives the victim's access and refresh tokens and can call the API as the victim.",
      fix: "Always use PKCE with `S256`, for every client type (RFC 9700 recommends it even for confidential clients), and have the IdP reject authorization requests without a `code_challenge`.",
      refs: [{ label: "RFC 7636 §1", url: "https://www.rfc-editor.org/rfc/rfc7636#section-1" }],
    },
  ],
  refs: [
    { label: "OpenID Connect Core 1.0", url: "https://openid.net/specs/openid-connect-core-1_0.html" },
    { label: "RFC 6749 OAuth 2.0", url: "https://www.rfc-editor.org/rfc/rfc6749" },
    { label: "RFC 7636 PKCE", url: "https://www.rfc-editor.org/rfc/rfc7636" },
    { label: "RFC 9700 OAuth 2.0 Security BCP", url: "https://www.rfc-editor.org/rfc/rfc9700" },
  ],
};
