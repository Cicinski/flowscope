import type { Flow } from "../model";
import { sampleJwt, T0 } from "../lib/encode";
import { PKCE_CHALLENGE, PKCE_VERIFIER } from "./oidc-code-pkce";

/** The client's DPoP public key (a real P-256 point). */
export const DPOP_JWK = {
  kty: "EC",
  crv: "P-256",
  x: "qAXrrevjyNQHsqq6JVLoKiMMxnwNyZA-k_LEH3BIQxQ",
  y: "uyj5PnzVL8Ma1q0VDM5QQjQImxAAqfHDpC1_4KV4DEE",
};

/** RFC 7638 thumbprint of DPOP_JWK: BASE64URL(SHA-256({"crv","kty","x","y"})). Verified in tests. */
export const DPOP_JKT = "O9V9krQv0yhuUt60sBx5Jd3hM0Mtn4G5JPOO7s4CPKk";

export const REQUEST_URI = "urn:ietf:params:oauth:request_uri:6esc_11ACC5bwc014ltc14eY22c";

export const DPOP_TOKEN_PROOF = sampleJwt(
  { typ: "dpop+jwt", alg: "ES256", jwk: DPOP_JWK },
  { jti: "-BwC3ESc6acc2lTc", htm: "POST", htu: "https://as.bank.example/token", iat: T0 + 30 },
);

export const DPOP_ACCESS_TOKEN = sampleJwt(
  { alg: "PS256", typ: "at+jwt", kid: "as-2026-11" },
  {
    iss: "https://as.bank.example",
    sub: "cust-55102",
    client_id: "budget-app",
    aud: "https://api.bank.example/accounts",
    scope: "accounts:read",
    acr: "urn:bank:loa:sca",
    iat: T0 + 31,
    exp: T0 + 31 + 300,
    jti: "8a2f60d4-3b17-4f0e-9c55-7e1b9d02a6c3",
    cnf: { jkt: DPOP_JKT },
  },
);

/** BASE64URL(SHA-256(DPOP_ACCESS_TOKEN)). Verified in tests. */
export const ATH = "D9_FNngtFwP0hbEpsXq3i5ux6-IUo-bO7CMq0SPvx_M";

export const DPOP_API_PROOF = sampleJwt(
  { typ: "dpop+jwt", alg: "ES256", jwk: DPOP_JWK },
  { jti: "e1j3V_bKic8-LAEB", htm: "GET", htu: "https://api.bank.example/accounts", iat: T0 + 40, ath: ATH },
);

const PROOF_FIELDS = {
  typ: "`dpop+jwt`: a DPoP proof, nothing else.",
  alg: "ES256 (ECDSA P-256). FAPI 2.0 allows PS256, ES256 and EdDSA.",
  jwk: "The client's **public** key, embedded in the proof. The server checks the signature with it and computes its thumbprint.",
  jti: "Unique per proof. The server remembers recent ones to block replays.",
  htm: "HTTP method this proof is for.",
  htu: "Exact URL this proof is for (no query string). A proof made for one endpoint is useless at another.",
  iat: "When the proof was made. Servers accept only a few seconds or minutes of skew.",
};

export const fapi2ParDpop: Flow = {
  id: "fapi2-par-dpop",
  title: "FAPI 2.0: pushed authorization requests + DPoP",
  category: "Advanced OAuth",
  level: "advanced",
  summary:
    "The high-security OAuth profile banks use. Authorization parameters never travel through the browser ([[PAR]]), and every access token is bound to a key the app holds ([[DPoP]]): a stolen token is useless without that key.",
  whereYouSeeIt:
    "Open banking and open finance (UK, Brazil, Australia CDR, Saudi Arabia, the EU's FiDA), health data APIs, and any API where a leaked token would mean moving money.",
  actors: [
    { id: "browser", label: "Browser", kind: "browser" },
    { id: "app", label: "Budget app", kind: "app", role: "Confidential client" },
    { id: "as", label: "Bank auth server", kind: "idp", role: "Authorization server" },
    { id: "api", label: "Accounts API", kind: "api", role: "Resource server" },
  ],
  steps: [
    {
      id: "keys",
      from: "app",
      to: "app",
      kind: "internal",
      label: "PKCE verifier + DPoP key pair",
      title: "The app prepares its secrets",
      explain: {
        new: "Before anything else, the app makes two secrets: a random [[PKCE]] value for this login, and a key pair that its tokens will be tied to. The private key never leaves the app.",
        engineer: "PKCE S256 is mandatory in FAPI 2.0. The DPoP key is ES256 or PS256; ideally non-exportable (HSM, [[KMS]], or a WebCrypto key with `extractable: false`).",
      },
      artefacts: [{ kind: "json", label: "DPoP public key (JWK)", value: JSON.stringify(DPOP_JWK, null, 2) }],
    },
    {
      id: "par",
      from: "app",
      to: "as",
      kind: "request",
      label: "POST /par (private_key_jwt)",
      title: "Pushed authorization request: the app sends the request directly",
      explain: {
        new: "In normal OAuth, all the login parameters ride in the browser's address bar, where they can be read or changed. Here, the app sends them **straight to the bank** over a back channel, and proves who it is while doing so.",
        engineer:
          "[[PAR]] (RFC 9126) with client authentication (`private_key_jwt` or mTLS; client secrets are not allowed in FAPI 2.0). `dpop_jkt` binds the future authorization code to the app's DPoP key.",
        security: "Parameters cannot be tampered with in the browser, cannot leak through referrer headers or logs, and the bank authenticates the client before the user even sees a login page.",
      },
      artefacts: [
        {
          kind: "http",
          label: "Request",
          value:
            "POST /par HTTP/1.1\nHost: as.bank.example\nContent-Type: application/x-www-form-urlencoded\n\n" +
            "response_type=code&client_id=budget-app\n&redirect_uri=https%3A%2F%2Fbudget.example%2Fcb\n&scope=accounts%3Aread&state=af0ifjsldkj\n" +
            `&code_challenge=${PKCE_CHALLENGE}&code_challenge_method=S256\n&dpop_jkt=${DPOP_JKT}\n` +
            "&client_assertion_type=urn%3Aietf%3Aparams%3Aoauth%3Aclient-assertion-type%3Ajwt-bearer\n&client_assertion=eyJhbGciOiJQUzI1NiIsImtpZCI6ImJ1ZGdldC0x…",
        },
      ],
    },
    {
      id: "par-validate",
      from: "as",
      to: "as",
      kind: "internal",
      label: "authenticate client, validate request",
      title: "The bank checks the request before any user is involved",
      explain: {
        new: "The bank checks which app is asking, that the return address is registered, and that the app is allowed what it asks for.",
        engineer: "All the checks of a normal authorization request, done server side with an authenticated client.",
      },
      checks: [
        "client assertion signed with the client's registered key",
        "redirect_uri exactly matches a registered one",
        "code_challenge present with method S256",
        "requested scope allowed for this client",
      ],
    },
    {
      id: "par-response",
      from: "as",
      to: "app",
      kind: "response",
      label: "201 {request_uri, expires_in: 60}",
      title: "The bank returns a one-time reference",
      explain: {
        new: "The bank stores the request and gives the app a short, one-time reference to it.",
        engineer: "`request_uri` is single use and short-lived (60 seconds here).",
      },
      artefacts: [{ kind: "json", label: "Response body", value: JSON.stringify({ request_uri: REQUEST_URI, expires_in: 60 }, null, 2) }],
    },
    {
      id: "redirect-authorize",
      from: "app",
      to: "browser",
      kind: "redirect",
      label: "302 → /authorize?client_id&request_uri",
      title: "Only the reference goes through the browser",
      explain: {
        new: "The browser is sent to the bank's login page with just two values: which app, and the reference. Nothing sensitive is in the URL.",
        engineer: "FAPI 2.0 requires PAR: the authorization endpoint rejects requests that carry parameters directly.",
      },
      artefacts: [
        {
          kind: "url",
          label: "Location header",
          value: "https://as.bank.example/authorize?client_id=budget-app&request_uri=" + encodeURIComponent(REQUEST_URI),
          fields: { client_id: "Which app.", request_uri: "Reference to the pushed request. The bank looks up everything else from it." },
        },
      ],
    },
    {
      id: "login",
      from: "browser",
      to: "as",
      kind: "request",
      label: "GET /authorize → strong customer authentication + consent",
      title: "The customer logs in strongly and consents",
      explain: {
        new: "The customer logs in to their bank (with [[MFA]], as payment regulations require) and approves: \"Budget app may read my accounts\".",
        engineer: "Strong customer authentication (PSD2 SCA). `request_uri` is consumed: a second use fails.",
      },
      checks: ["request_uri exists, is unexpired and unused", "client_id matches the pushed request", "SCA completed and consent recorded"],
    },
    {
      id: "callback",
      from: "as",
      to: "browser",
      kind: "redirect",
      label: "302 → app /cb?code&state&iss",
      title: "The bank returns a code, and names itself",
      explain: {
        new: "The bank sends the browser back with a one-time code, plus its own name so the app can be sure the code came from the bank it asked.",
        engineer: "The `iss` response parameter (RFC 9207) is mandatory in FAPI 2.0. It defeats mix-up attacks when an app talks to several authorization servers.",
      },
      artefacts: [
        {
          kind: "url",
          label: "Location header",
          value: "https://budget.example/cb?code=SplxlOBeZQQYbYS6WxSbIA&state=af0ifjsldkj&iss=https%3A%2F%2Fas.bank.example",
          fields: { code: "One-time authorization code, bound to the PKCE challenge and to the DPoP key thumbprint.", state: "CSRF protection.", iss: "Who issued the code." },
        },
      ],
    },
    {
      id: "callback-check",
      from: "browser",
      to: "app",
      kind: "request",
      label: "GET /cb?code=…&state=…&iss=…",
      title: "The app checks the callback",
      explain: {
        new: "The app checks this is the login it started, at the bank it started it with.",
        engineer: "Compare `state` with the session, and `iss` with the issuer it sent the user to.",
      },
      checks: ["state matches the session", "iss is https://as.bank.example"],
    },
    {
      id: "token-proof",
      from: "app",
      to: "app",
      kind: "internal",
      label: "sign DPoP proof for POST /token",
      title: "The app signs a proof for the token request",
      explain: {
        new: "Before calling the bank, the app signs a small note with its private key: \"this exact request (POST to /token), right now\".",
        engineer: "A [[DPoP]] proof JWT (RFC 9449 §4) with the public key in the header.",
      },
      artefacts: [{ kind: "jwt", label: "DPoP proof (decoded)", value: DPOP_TOKEN_PROOF, fields: PROOF_FIELDS }],
    },
    {
      id: "token-request",
      from: "app",
      to: "as",
      kind: "request",
      label: "POST /token code + verifier, DPoP: …",
      title: "The app exchanges the code",
      explain: {
        new: "The app sends the code, the PKCE secret, its signed client identity and the DPoP proof.",
        engineer: "Authorization code grant with `private_key_jwt` client authentication and a `DPoP` header.",
      },
      artefacts: [
        {
          kind: "http",
          label: "Request",
          value:
            "POST /token HTTP/1.1\nHost: as.bank.example\nContent-Type: application/x-www-form-urlencoded\nDPoP: " +
            DPOP_TOKEN_PROOF.slice(0, 48) +
            "…\n\ngrant_type=authorization_code&code=SplxlOBeZQQYbYS6WxSbIA\n&redirect_uri=https%3A%2F%2Fbudget.example%2Fcb\n" +
            `&code_verifier=${PKCE_VERIFIER}\n&client_assertion_type=urn%3Aietf%3Aparams%3Aoauth%3Aclient-assertion-type%3Ajwt-bearer\n&client_assertion=eyJhbGciOiJQUzI1NiIsImtpZCI6ImJ1ZGdldC0x…`,
        },
      ],
    },
    {
      id: "token-validate",
      from: "as",
      to: "as",
      kind: "internal",
      label: "check client, PKCE, DPoP proof",
      title: "The bank checks everything, including the key",
      explain: {
        new: "The bank checks the app's identity, the PKCE secret, and that the DPoP proof was signed by **the same key** the app named at the start.",
        engineer: "Verify the proof with its embedded `jwk`; its RFC 7638 thumbprint must equal the `dpop_jkt` from the pushed request.",
      },
      checks: [
        "client assertion valid",
        "SHA-256(code_verifier) equals the code_challenge",
        "DPoP proof signature valid with its jwk",
        "proof htm/htu are POST https://as.bank.example/token",
        "jwk thumbprint equals dpop_jkt from the pushed request",
      ],
    },
    {
      id: "token-response",
      from: "as",
      to: "app",
      kind: "response",
      label: "200 {access_token, token_type: DPoP}",
      title: "The app receives a key-bound access token",
      explain: {
        new: "The access token has the app's key fingerprint written inside it. Whoever presents it must also prove they hold that key.",
        engineer: "`token_type: DPoP`. The `cnf.jkt` claim holds the key thumbprint (RFC 9449 §6).",
      },
      artefacts: [
        {
          kind: "jwt",
          label: "Access token (decoded)",
          value: DPOP_ACCESS_TOKEN,
          fields: {
            iss: "The bank's authorization server.",
            sub: "The customer (pseudonymous ID).",
            client_id: "The Budget app.",
            aud: "Only the Accounts API.",
            scope: "Read-only.",
            acr: "How strongly the customer authenticated: SCA.",
            iat: "Issued at.",
            exp: "5 minutes.",
            jti: "Token ID.",
            cnf: "Confirmation: `jkt` is the thumbprint of the only key allowed to use this token.",
            alg: "PS256 (RSA-PSS), as FAPI 2.0 requires instead of RS256.",
            typ: "`at+jwt`: an access token.",
            kid: "Signing key ID.",
          },
        },
      ],
    },
    {
      id: "api-proof",
      from: "app",
      to: "app",
      kind: "internal",
      label: "sign DPoP proof for GET /accounts (ath)",
      title: "A fresh proof for every API call",
      explain: {
        new: "For each API call, the app signs a new proof for that exact request, including a fingerprint of the access token it is about to use.",
        engineer: "`ath` = BASE64URL(SHA-256(access token)) ties the proof to this token.",
      },
      artefacts: [
        {
          kind: "jwt",
          label: "DPoP proof (decoded)",
          value: DPOP_API_PROOF,
          fields: { ...PROOF_FIELDS, ath: "Hash of the access token sent with this proof. A proof cannot be paired with a different token." },
        },
      ],
    },
    {
      id: "api-call",
      from: "app",
      to: "api",
      kind: "request",
      label: "GET /accounts Authorization: DPoP …",
      title: "The app calls the Accounts API",
      explain: {
        new: "The app sends the token and the fresh proof. The API checks both, and that they belong together.",
        engineer: "Scheme `DPoP`, not `Bearer`. The `DPoP` header carries the proof.",
        security: "A thief who copies the token from a log, a proxy or a browser extension cannot make a valid proof without the private key. See *Break it*.",
      },
      artefacts: [
        {
          kind: "http",
          label: "Request",
          value: `GET /accounts HTTP/1.1\nHost: api.bank.example\nAuthorization: DPoP ${DPOP_ACCESS_TOKEN.slice(0, 40)}…\nDPoP: ${DPOP_API_PROOF.slice(0, 40)}…`,
        },
      ],
      checks: [
        "access token signature, iss, aud and exp valid",
        "proof signature valid with its jwk",
        "jwk thumbprint equals the token's cnf.jkt",
        "ath is the SHA-256 of this access token",
        "htm/htu match this request",
        "proof iat is recent and jti not seen before",
      ],
    },
    {
      id: "api-response",
      from: "api",
      to: "app",
      kind: "response",
      label: "200 [accounts]",
      title: "The API answers",
      explain: {
        new: "Access granted: right app, right key, right customer, right scope.",
        engineer: "Return `DPoP-Nonce` if the API wants server-chosen nonces for extra replay protection.",
      },
    },
  ],
  breaks: [
    {
      id: "no-key-binding",
      title: "API treats DPoP tokens as plain bearer tokens",
      change: "The Accounts API validates the access token and the proof's signature, but never checks that the proof's key is the one the token is bound to.",
      removeChecks: { "api-call": ["jwk thumbprint equals the token's cnf.jkt", "ath is the SHA-256 of this access token"] },
      extraActors: [{ id: "attacker", label: "Attacker", role: "Copied token from a log", kind: "attacker" }],
      insert: [
        {
          after: "api-response",
          steps: [
            {
              id: "atk-steal",
              from: "attacker",
              to: "attacker",
              kind: "internal",
              label: "token from gateway log + own key pair",
              title: "The attacker has the token, but not the app's key",
              explain: {
                new: "The access token leaked into an API gateway's debug log. The attacker generates their **own** key pair and signs a perfectly valid DPoP proof with it.",
                engineer: "A proof signed by an attacker key is internally consistent: its signature matches its own `jwk`.",
              },
            },
            {
              id: "atk-call",
              from: "attacker",
              to: "api",
              kind: "request",
              label: "GET /accounts DPoP <stolen token> + proof (attacker key)",
              title: "The API accepts the stolen token",
              explain: {
                new: "The API sees a valid token and a valid proof, and never asks whether they belong together. The customer's accounts are exposed.",
                engineer: "Without the `cnf.jkt` comparison, DPoP gives no protection over bearer tokens.",
              },
            },
          ],
        },
      ],
      outcome: "All the work of sender-constraining is thrown away by one missing comparison. The token is a bearer token again.",
      fix: "Compare the proof key's RFC 7638 thumbprint with `cnf.jkt`, and `ath` with the token's hash, on every request. Use a maintained library and test this case explicitly (01-open-banking-fapi has e2e tests for it).",
      refs: [{ label: "RFC 9449 §7 (protected resource checks)", url: "https://www.rfc-editor.org/rfc/rfc9449#section-7" }],
    },
    {
      id: "proof-replay",
      title: "API does not reject replayed proofs",
      change: "The API accepts any proof that matches the token, however old, and does not remember `jti`.",
      removeChecks: { "api-call": ["proof iat is recent and jti not seen before"] },
      extraActors: [{ id: "attacker", label: "Attacker", role: "Copied a whole request", kind: "attacker" }],
      insert: [
        {
          after: "api-response",
          steps: [
            {
              id: "atk-replay",
              from: "attacker",
              to: "api",
              kind: "request",
              label: "GET /accounts (copied token + copied proof)",
              title: "A captured request is replayed",
              explain: {
                new: "The attacker copied a complete request (token and proof) from a TLS-terminating proxy. They cannot make new proofs, but they can resend this one, as often as they like, until the token expires.",
                engineer: "Replay is limited to the same method and URL (`htm`/`htu`), which is why it is less severe than the previous scenario, but reads of account data are enough to hurt.",
              },
            },
          ],
        },
      ],
      outcome: "Captured requests can be replayed for the token's lifetime. Bounded damage, but still unauthorised access to account data.",
      fix: "Accept proofs only within a short `iat` window, cache `jti` values for that window, and use server-provided `DPoP-Nonce` for high-value endpoints.",
      refs: [{ label: "RFC 9449 §11.1 (proof replay)", url: "https://www.rfc-editor.org/rfc/rfc9449#section-11.1" }],
    },
  ],
  refs: [
    { label: "FAPI 2.0 Security Profile", url: "https://openid.net/specs/fapi-security-profile-2_0-final.html" },
    { label: "RFC 9126 (PAR)", url: "https://www.rfc-editor.org/rfc/rfc9126" },
    { label: "RFC 9449 (DPoP)", url: "https://www.rfc-editor.org/rfc/rfc9449" },
    { label: "RFC 9207 (iss parameter)", url: "https://www.rfc-editor.org/rfc/rfc9207" },
  ],
};
