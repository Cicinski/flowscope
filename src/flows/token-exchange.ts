import type { Flow } from "../model";
import { sampleJwt, T0 } from "../lib/encode";

export const USER_TOKEN = sampleJwt(
  { alg: "RS256", typ: "at+jwt", kid: "idp-2026-11" },
  {
    iss: "https://idp.example.com",
    sub: "u-7d2f91",
    client_id: "banking-app",
    aud: "https://orders.example.com",
    scope: "orders:write payments:create",
    iat: T0,
    exp: T0 + 600,
    jti: "0d6c9e41-7a52-4b38-9e1f-c2a7b5d3e860",
  },
);

export const EXCHANGED_TOKEN = sampleJwt(
  { alg: "RS256", typ: "at+jwt", kid: "idp-2026-11" },
  {
    iss: "https://idp.example.com",
    sub: "u-7d2f91",
    client_id: "orders-api",
    aud: "https://payments.example.com",
    scope: "payments:create",
    act: { sub: "orders-api" },
    iat: T0 + 20,
    exp: T0 + 20 + 120,
    jti: "5b81f0c3-2e9d-4a67-8c14-9f3e2d7a1b05",
  },
);

const COMMON = {
  iss: "Issuer: the company IdP.",
  sub: "The customer. Stays the same through the exchange: the action is still **for** her.",
  iat: "Issued at.",
  jti: "Token ID.",
  alg: "Signature algorithm.",
  typ: "`at+jwt`: an access token.",
  kid: "Signing key ID.",
};

export const tokenExchange: Flow = {
  id: "token-exchange",
  title: "Token exchange for delegation (RFC 8693)",
  category: "Advanced OAuth",
  level: "advanced",
  summary:
    "An API that received a user's token needs to call **another** API for that user. Instead of forwarding the token (wrong audience, too much power), it trades it at the authorization server for a new, narrower token that records who is acting on whose behalf.",
  whereYouSeeIt:
    "Microservice chains, API gateways, Entra ID's on-behalf-of flow, Keycloak and Okta token exchange, AI agents acting for a user (see project 09), cross-domain calls between companies.",
  actors: [
    { id: "app", label: "Banking app", kind: "app", role: "Client" },
    { id: "orders", label: "Orders API", kind: "api", role: "Resource server + client" },
    { id: "idp", label: "Auth server", kind: "idp", role: "Token exchange (STS)" },
    { id: "payments", label: "Payments API", kind: "api", role: "Downstream API" },
  ],
  steps: [
    {
      id: "call-orders",
      from: "app",
      to: "orders",
      kind: "request",
      label: "POST /orders Bearer <user token, aud=orders>",
      title: "The app places an order for the customer",
      explain: {
        new: "Jane buys something in the banking app's shop. The app calls the Orders API with Jane's access token, which says \"Jane, for the Orders API\".",
        engineer: "Normal bearer call. The token's `aud` is the Orders API only.",
      },
      artefacts: [
        {
          kind: "jwt",
          label: "Jane's access token (decoded)",
          value: USER_TOKEN,
          fields: {
            ...COMMON,
            client_id: "The banking app got this token.",
            aud: "Valid **only** at the Orders API.",
            scope: "What Jane allowed the banking app to do.",
            exp: "10 minutes.",
          },
        },
      ],
    },
    {
      id: "orders-validate",
      from: "orders",
      to: "orders",
      kind: "internal",
      label: "validate token (aud=orders)",
      title: "The Orders API validates the token",
      explain: {
        new: "The Orders API checks the token is genuine and meant for it.",
        engineer: "Signature via [[JWKS]], `iss`, `aud`, `exp`, scope `orders:write`.",
      },
      checks: ["signature valid (JWKS)", "aud is https://orders.example.com", "scope includes orders:write"],
    },
    {
      id: "need-payment",
      from: "orders",
      to: "orders",
      kind: "internal",
      label: "need Payments API → do not forward the token",
      title: "The Orders API needs to call Payments, and must not forward the token",
      explain: {
        new: "To complete the order, the Orders API must ask the Payments API to take the money. It could just pass Jane's token along, but that token is not meant for Payments, and a Payments API that accepted it would accept any token from anywhere.",
        engineer: "Forwarding means the downstream API must skip its `aud` check, and every service in the chain holds a token powerful enough to call every other service. Token exchange gives each hop its own narrow token.",
        security: "Forwarding user tokens turns the compromise of any one service into access to all of them. It also erases the trail of which service actually made the call.",
      },
    },
    {
      id: "exchange-request",
      from: "orders",
      to: "idp",
      kind: "request",
      label: "POST /token grant_type=token-exchange",
      title: "The Orders API asks to swap the token",
      explain: {
        new: "The Orders API goes to the authorization server: \"here is Jane's token for me; please give me a token for the Payments API, only to create a payment, on her behalf\".",
        engineer:
          "RFC 8693: `grant_type=urn:ietf:params:oauth:grant-type:token-exchange`, `subject_token` (Jane's token), `audience` (or `resource`), a narrower `scope`. The Orders API authenticates as a client itself.",
      },
      artefacts: [
        {
          kind: "http",
          label: "Request",
          value:
            "POST /token HTTP/1.1\nHost: idp.example.com\nContent-Type: application/x-www-form-urlencoded\n\n" +
            "grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Atoken-exchange\n" +
            `&subject_token=${USER_TOKEN.slice(0, 40)}…\n` +
            "&subject_token_type=urn%3Aietf%3Aparams%3Aoauth%3Atoken-type%3Aaccess_token\n" +
            "&audience=https%3A%2F%2Fpayments.example.com&scope=payments%3Acreate\n" +
            "&client_assertion_type=urn%3Aietf%3Aparams%3Aoauth%3Aclient-assertion-type%3Ajwt-bearer&client_assertion=eyJhbGciOi…",
          fields: {
            subject_token: "The token of the person the action is for.",
            audience: "Where the new token will be used.",
            scope: "Only what this hop needs: a subset of what Jane granted.",
            client_assertion: "The Orders API proves its own identity. It becomes the **actor**.",
          },
        },
      ],
    },
    {
      id: "exchange-policy",
      from: "idp",
      to: "idp",
      kind: "internal",
      label: "may orders-api act for Jane at payments?",
      title: "The authorization server applies exchange policy",
      explain: {
        new: "The server checks Jane's token is genuine and still valid, and that the Orders API is **allowed** to make this swap. Not every service may get tokens for every other service.",
        engineer: "Exchange policy is per (actor client, subject token audience, target audience). Scopes are reduced, never widened.",
      },
      checks: [
        "Orders API authenticated as a client",
        "subject_token valid and issued by this server",
        "subject_token audience is the Orders API",
        "policy allows orders-api to exchange for audience payments",
        "requested scope is within the subject token's scope",
      ],
    },
    {
      id: "exchange-response",
      from: "idp",
      to: "orders",
      kind: "response",
      label: "200 {access_token (aud=payments, act=orders-api)}",
      title: "A new, narrower token that records the chain",
      explain: {
        new: "The new token says: \"for Jane, used by the Orders API, only at the Payments API, only to create a payment, for two minutes\".",
        engineer: "`issued_token_type` is an access token. The `act` claim records the actor (delegation). Without `act`, it would be impersonation: the Payments API could not tell Jane from the service.",
      },
      artefacts: [
        {
          kind: "jwt",
          label: "Exchanged token (decoded)",
          value: EXCHANGED_TOKEN,
          fields: {
            ...COMMON,
            client_id: "The Orders API obtained this token.",
            aud: "Only the Payments API.",
            scope: "Narrowed to exactly one permission.",
            act: "Actor: who is acting for the subject. Nested `act` claims show longer chains.",
            exp: "2 minutes: just long enough for this call.",
          },
        },
      ],
    },
    {
      id: "call-payments",
      from: "orders",
      to: "payments",
      kind: "request",
      label: "POST /payments Bearer <exchanged token>",
      title: "The Orders API calls Payments",
      explain: {
        new: "The Payments API sees exactly who the money is for (Jane) and which service is asking (Orders).",
        engineer: "Standard validation plus a policy on the actor.",
      },
      checks: ["aud is https://payments.example.com", "scope includes payments:create", "act.sub is an allowed caller (orders-api)", "payment source account belongs to sub"],
    },
    {
      id: "payments-ok",
      from: "payments",
      to: "orders",
      kind: "response",
      label: "201 payment created",
      title: "The payment is created, with a full audit trail",
      explain: {
        new: "The payment goes through. The audit log records: customer Jane, via the Orders API, via the banking app.",
        engineer: "Log `sub`, `act.sub` and the token `jti`s for the whole chain.",
      },
    },
    {
      id: "orders-ok",
      from: "orders",
      to: "app",
      kind: "response",
      label: "201 order placed",
      title: "The order is confirmed",
      explain: {
        new: "Jane sees her order confirmed. She never noticed the token swap.",
        engineer: "Cache exchanged tokens per (subject, audience, scope) until shortly before `exp`.",
      },
    },
  ],
  breaks: [
    {
      id: "unrestricted-exchange",
      title: "Any service may exchange any token for any audience",
      change: "The authorization server allows token exchange for every client, to every audience, without checking who the subject token was for.",
      removeChecks: {
        "exchange-policy": ["subject_token audience is the Orders API", "policy allows orders-api to exchange for audience payments"],
      },
      extraActors: [{ id: "attacker", label: "Hacked service", role: "Newsletter service", kind: "attacker" }],
      insert: [
        {
          after: "orders-ok",
          steps: [
            {
              id: "atk-exchange",
              from: "attacker",
              to: "idp",
              kind: "request",
              label: "token-exchange: Jane's newsletter token → audience=payments",
              title: "A low-value service upgrades a token",
              explain: {
                new: "The newsletter service was hacked. It receives Jane's token (meant only for newsletters) and asks the server to swap it for a token at the Payments API. Nothing stops it.",
                engineer: "Missing exchange policy: any authenticated client can turn any subject token into a token for any audience.",
              },
            },
            {
              id: "atk-pay",
              from: "attacker",
              to: "payments",
              kind: "request",
              label: "POST /payments (aud=payments, act=newsletter)",
              title: "The attacker moves Jane's money",
              explain: {
                new: "The Payments API receives a genuine token for Jane with the right audience. If it does not check **who** the actor is, the payment goes through.",
                engineer: "Defence in depth: the `act.sub` allowlist at the Payments API would still have stopped it.",
              },
            },
          ],
        },
      ],
      outcome: "Token exchange becomes a privilege escalation service: the weakest service in the company can act anywhere for anyone whose token it sees.",
      fix: "Define exchange policy explicitly: which client may exchange tokens issued for which audience, into which target audience and scopes. Downstream APIs also check `act` against an allowlist.",
      refs: [{ label: "RFC 8693 §5 (security considerations)", url: "https://www.rfc-editor.org/rfc/rfc8693#section-5" }],
    },
  ],
  refs: [
    { label: "RFC 8693 (OAuth 2.0 Token Exchange)", url: "https://www.rfc-editor.org/rfc/rfc8693" },
    { label: "Microsoft identity platform on-behalf-of flow", url: "https://learn.microsoft.com/entra/identity-platform/v2-oauth2-on-behalf-of-flow" },
  ],
};
