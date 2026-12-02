import type { Flow } from "../model";
import { sampleJwt, T0 } from "../lib/encode";

const LATER = T0 + 8 * 3600;

export const ID_TOKEN_HINT = sampleJwt(
  { alg: "RS256", typ: "JWT", kid: "idp-2026-11" },
  { iss: "https://idp.example.com", sub: "u-7d2f91", aud: "webshop", sid: "s-41c0a9", iat: T0, exp: T0 + 300 },
);

export const LOGOUT_TOKEN = sampleJwt(
  { alg: "RS256", typ: "logout+jwt", kid: "idp-2026-11" },
  {
    iss: "https://idp.example.com",
    aud: "support-portal",
    iat: LATER,
    exp: LATER + 120,
    jti: "c41e6f0b-9a2d-4c77-bf35-2e8d1a6c0f94",
    sub: "u-7d2f91",
    sid: "s-41c0a9",
    events: { "http://schemas.openid.net/event/backchannel-logout": {} },
  },
);

export const oidcLogout: Flow = {
  id: "oidc-logout",
  title: "OpenID Connect logout (RP-initiated + back-channel)",
  category: "OAuth 2.0 & OpenID Connect",
  level: "advanced",
  summary:
    "The user signs out of one app. That app asks the identity provider to end the login there too, and the IdP tells every **other** app with a session **server to server** ([[back-channel logout]]), so it works even if the browser is closed.",
  whereYouSeeIt:
    "\"Sign out of all apps\" in Keycloak, Okta, Auth0, Entra ID; banking and healthcare portals where several apps share one login and regulators expect logout to mean logout.",
  actors: [
    { id: "browser", label: "Browser", kind: "browser" },
    { id: "shop", label: "Webshop", kind: "app", role: "Relying Party (RP)" },
    { id: "idp", label: "Auth server", kind: "idp", role: "OpenID Provider (OP)" },
    { id: "support", label: "Support portal", kind: "app", role: "Another RP, same login" },
  ],
  steps: [
    {
      id: "click",
      from: "browser",
      to: "shop",
      kind: "request",
      label: "POST /logout (CSRF token)",
      title: "The user clicks \"Sign out\" in the webshop",
      explain: {
        new: "Jane signed in once this morning and used both the webshop and the support portal. She clicks **Sign out** in the webshop.",
        engineer: "Logout is a state-changing action: POST with a CSRF token.",
      },
    },
    {
      id: "shop-local",
      from: "shop",
      to: "shop",
      kind: "internal",
      label: "delete session, keep id_token for the hint",
      title: "The webshop ends its own session first",
      explain: {
        new: "The webshop deletes its own [[session]] straight away, so Jane is out of the webshop even if something later fails.",
        engineer: "Delete the server-side session and its tokens, but keep the ID token long enough to send as `id_token_hint`. Revoke the [[refresh token]] (RFC 7009) if it has one.",
      },
    },
    {
      id: "to-idp",
      from: "shop",
      to: "browser",
      kind: "redirect",
      label: "302 → /logout?id_token_hint=…&post_logout_redirect_uri=…",
      title: "RP-initiated logout: the browser goes to the IdP",
      explain: {
        new: "The webshop sends the browser to the IdP's logout page, with proof of who is logging out and where to come back to afterwards.",
        engineer: "OpenID Connect RP-Initiated Logout 1.0: `end_session_endpoint` from discovery, with `id_token_hint`, `post_logout_redirect_uri`, `client_id` and `state`.",
      },
      artefacts: [
        {
          kind: "url",
          label: "Location header",
          value:
            "https://idp.example.com/logout?id_token_hint=" +
            ID_TOKEN_HINT +
            "&post_logout_redirect_uri=https%3A%2F%2Fshop.example.com%2Fsigned-out&client_id=webshop&state=Yk3q9TzvB1",
          fields: {
            id_token_hint: "The ID token the webshop received at login. Tells the IdP which user and which session (`sid`) is ending, and that the request comes from a real client. It may already be expired: that is allowed here.",
            post_logout_redirect_uri: "Where to send the user afterwards. Must exactly match a URI registered for this client.",
            client_id: "Which client is asking.",
            state: "Returned unchanged, so the webshop can tie the final redirect to this logout.",
          },
        },
        {
          kind: "jwt",
          label: "id_token_hint (decoded)",
          value: ID_TOKEN_HINT,
          fields: {
            iss: "Issued by this IdP.",
            sub: "The user.",
            aud: "The webshop's client_id.",
            sid: "The IdP session ID. The IdP uses it to find every app that shares this login.",
            iat: "Issued at.",
            exp: "Expired hours ago, which is normal: the hint is accepted if its signature is valid.",
            alg: "Signature algorithm.",
            typ: "JWT.",
            kid: "Signing key ID.",
          },
        },
      ],
    },
    {
      id: "idp-receive",
      from: "browser",
      to: "idp",
      kind: "request",
      label: "GET /logout?id_token_hint=…",
      title: "The IdP checks the logout request",
      explain: {
        new: "The IdP checks the hint is a token it really issued, and that the return address belongs to the webshop. Without a valid hint, it asks Jane to confirm she wants to log out.",
        engineer: "Validate the hint's signature and `iss` (ignore `exp`). The `post_logout_redirect_uri` must exactly match one registered for `client_id`.",
      },
      checks: [
        "id_token_hint signature is valid and iss is this IdP",
        "post_logout_redirect_uri exactly matches one registered for the client",
        "without a valid hint, the user confirms the logout",
      ],
    },
    {
      id: "idp-end",
      from: "idp",
      to: "idp",
      kind: "internal",
      label: "end session s-41c0a9, list RPs → Support portal",
      title: "The IdP ends its session and lists the other apps",
      explain: {
        new: "The IdP ends Jane's login and looks up which other apps received tokens during this login: the support portal.",
        engineer: "For each RP with a registered `backchannel_logout_uri` that got tokens in this session, send a logout token.",
      },
    },
    {
      id: "backchannel",
      from: "idp",
      to: "support",
      kind: "request",
      label: "POST /backchannel-logout logout_token=…",
      title: "Back-channel: the IdP calls the support portal directly",
      explain: {
        new: "Instead of bouncing the browser around (like SAML single logout), the IdP calls the support portal's server directly. Closing the tab cannot stop it.",
        engineer: "OpenID Connect Back-Channel Logout 1.0: form POST of a signed `logout_token` to the RP's `backchannel_logout_uri`.",
        security: "The logout token is a JWT, but it is **not** an ID token. An RP that accepts any JWT from its IdP here could be tricked by a replayed ID token; the `typ` and `events` checks prevent that.",
      },
      artefacts: [
        {
          kind: "jwt",
          label: "logout_token (decoded)",
          value: LOGOUT_TOKEN,
          fields: {
            iss: "The IdP.",
            aud: "The support portal's client_id.",
            iat: "Issued at.",
            exp: "Short lifetime: 2 minutes.",
            jti: "Unique ID. The RP remembers it to reject replays.",
            sub: "The user.",
            sid: "The IdP session that ended. The RP deletes only sessions created from this login.",
            events: "Marks this JWT as a back-channel logout event. ID tokens never contain it.",
            alg: "Signature algorithm.",
            typ: "`logout+jwt`: explicitly typed so it cannot be confused with an ID token.",
            kid: "Signing key ID.",
          },
        },
      ],
    },
    {
      id: "support-validate",
      from: "support",
      to: "support",
      kind: "internal",
      label: "validate logout token, delete sessions with sid",
      title: "The support portal validates the token and ends the session",
      explain: {
        new: "The support portal checks the token is genuine and really a logout message, then deletes Jane's session from this login.",
        engineer: "Validate like an ID token, plus the logout-specific rules: `events` present, no `nonce`, `typ` = `logout+jwt`, `jti` unseen. Then delete sessions matching `sid` (or all sessions of `sub` if no `sid`).",
      },
      checks: [
        "signature valid (IdP's JWKS)",
        "iss is the IdP and aud is this client",
        "events contains the back-channel logout event",
        "typ is logout+jwt and there is no nonce",
        "jti not seen before",
        "sessions with this sid are deleted",
      ],
    },
    {
      id: "support-ack",
      from: "support",
      to: "idp",
      kind: "response",
      label: "200 OK",
      title: "The support portal confirms",
      explain: {
        new: "The support portal answers \"done\". If it does not answer, the IdP can retry or record the failure.",
        engineer: "`200 OK` with `Cache-Control: no-store`. Errors return `400` with an OAuth error JSON.",
      },
    },
    {
      id: "back-to-shop",
      from: "idp",
      to: "browser",
      kind: "redirect",
      label: "302 → shop /signed-out?state=…",
      title: "The browser goes back to the webshop",
      explain: {
        new: "The IdP sends Jane back to the webshop's \"you are signed out\" page.",
        engineer: "`Location: https://shop.example.com/signed-out?state=Yk3q9TzvB1`",
      },
    },
    {
      id: "signed-out",
      from: "browser",
      to: "shop",
      kind: "request",
      label: "GET /signed-out?state=…",
      title: "The webshop confirms",
      explain: {
        new: "Jane sees \"You are signed out\". The webshop, the support portal and the IdP have all ended her login.",
        engineer: "Check `state`, then show the page.",
      },
      checks: ["state matches the logout this browser started"],
    },
  ],
  breaks: [
    {
      id: "open-post-logout-redirect",
      title: "IdP accepts any post_logout_redirect_uri",
      change: "The IdP redirects to whatever `post_logout_redirect_uri` it receives, without checking it is registered for the client.",
      removeChecks: { "idp-receive": ["post_logout_redirect_uri exactly matches one registered for the client"] },
      extraActors: [{ id: "attacker", label: "Phishing site", role: "idp-example.co", kind: "attacker" }],
      insert: [
        {
          after: "@start",
          steps: [
            {
              id: "atk-link",
              from: "attacker",
              to: "browser",
              kind: "redirect",
              label: "link: idp.example.com/logout?post_logout_redirect_uri=https://idp-example.co/login",
              title: "The attacker sends a link to the real IdP",
              explain: {
                new: "The link points at the real identity provider, so it looks safe. Hidden inside: after logout, go to the attacker's lookalike login page.",
                engineer: "No `id_token_hint` is needed if the IdP skips confirmation, or the attacker uses their own valid hint.",
              },
            },
          ],
        },
        {
          after: "back-to-shop",
          steps: [
            {
              id: "atk-land",
              from: "browser",
              to: "attacker",
              kind: "request",
              label: "GET https://idp-example.co/login",
              title: "The user lands on a fake \"sign in again\" page",
              explain: {
                new: "Jane was just logged out by the real IdP, so a \"please sign in again\" page looks completely normal. She types her password into the attacker's site.",
                engineer: "An open redirector on the IdP's own domain: the most trusted domain in the company.",
              },
            },
          ],
        },
      ],
      outcome: "Credential phishing launched from the identity provider's own domain. Mail filters and users both trust the link.",
      fix: "Require exact matching of `post_logout_redirect_uri` against the client's registered list, and a valid `id_token_hint` (or user confirmation) before redirecting anywhere.",
      refs: [{ label: "RP-Initiated Logout §3", url: "https://openid.net/specs/openid-connect-rpinitiated-1_0.html#RedirectionAfterLogout" }],
    },
    {
      id: "logout-token-not-checked",
      title: "Support portal accepts any JWT as a logout token",
      change: "The support portal checks the signature but not that the JWT is a logout token (`typ`, `events`, no `nonce`).",
      removeChecks: {
        "support-validate": ["events contains the back-channel logout event", "typ is logout+jwt and there is no nonce"],
      },
      extraActors: [{ id: "attacker", label: "Insider", role: "Has old ID tokens", kind: "attacker" }],
      insert: [
        {
          after: "signed-out",
          steps: [
            {
              id: "atk-post",
              from: "attacker",
              to: "support",
              kind: "request",
              label: "POST /backchannel-logout logout_token=<a colleague's ID token>",
              title: "An ID token is replayed as a logout token",
              explain: {
                new: "ID tokens are often copied into logs and debugging tools. An insider takes a colleague's ID token and posts it to the logout endpoint. It is genuinely signed by the IdP, so it passes.",
                engineer: "Confusing one JWT type for another. Same issuer, same key, different purpose.",
              },
            },
            {
              id: "atk-effect",
              from: "support",
              to: "support",
              kind: "internal",
              label: "delete all sessions of sub",
              title: "The colleague is thrown out, whenever the insider likes",
              explain: {
                new: "The portal logs the colleague out. Repeated, it stops an on-call engineer from working during an incident.",
                engineer: "Forced logout via token confusion (JWT BCP, RFC 8725 §3.11).",
              },
            },
          ],
        },
      ],
      outcome: "Anyone holding any token from the IdP can end other people's sessions. The deeper lesson: a valid signature only says who issued a JWT, not what it is for.",
      fix: "Check `typ` (`logout+jwt`), the `events` claim and the absence of `nonce`; reject replays by `jti`. Use explicit typing for every JWT your system issues.",
      refs: [{ label: "RFC 8725 §3.11 (explicit typing)", url: "https://www.rfc-editor.org/rfc/rfc8725#section-3.11" }],
    },
  ],
  refs: [
    { label: "OpenID Connect RP-Initiated Logout 1.0", url: "https://openid.net/specs/openid-connect-rpinitiated-1_0.html" },
    { label: "OpenID Connect Back-Channel Logout 1.0", url: "https://openid.net/specs/openid-connect-backchannel-1_0.html" },
  ],
};
