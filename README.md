# flowscope

**See what really happens in the backend during identity flows, one step at a time.**

Live at **https://flowscope.cicinski.dev**

flowscope is an interactive web tool for people new to identity and access management: junior IAM and backend engineers, developers wiring up login for the first time, and support or security analysts who need to understand what happens behind a login, a token call or a provisioning event.

Pick a flow, press **Next**, and watch it play out on a sequence diagram:

- **Who talks to whom**: every arrow is a real request, response, browser redirect or internal check.
- **What is actually sent**: the real HTTP messages, URLs split into parameters, JWTs decoded claim by claim, SAML XML, SCIM JSON, WebAuthn client data, Kerberos messages, with every field explained.
- **What each side checks**: the list of validations the receiving backend must do before it continues (signature, `aud`, `state`, PKCE, `InResponseTo`, DPoP key binding, WebAuthn challenge and origin…).
- **Three levels of explanation** per step: *New to this* (plain language), *Engineer* (exact parameters and spec rules), *Security* (the attack this step prevents).
- **Break it**: switch off one protection and see the attack it was stopping.
- **Compare**: two flows side by side, with linked steps and a table of differences.
- **Flow builder**: architects describe their own flow in a few lines of text and present it with the same player.
- **Glossary**: dotted terms open a plain-language definition.

## Flows

18 flows, 185 steps, 29 break-it scenarios.

| Category | Flow | Break-it scenarios |
|---|---|---|
| Basics | Password + MFA login with a session cookie | session fixation; no rate limiting / MFA |
| OAuth 2.0 & OIDC | OpenID Connect login (authorization code + PKCE) | skip `state` (login CSRF); drop PKCE (code interception) |
| OAuth 2.0 & OIDC | Service-to-service access (client credentials, `private_key_jwt`) | API skips the audience check |
| OAuth 2.0 & OIDC | Refresh tokens with rotation and reuse detection | rotation turned off |
| OAuth 2.0 & OIDC | Device authorization grant (TV / CLI) | device-code phishing |
| OAuth 2.0 & OIDC | Logout: RP-initiated + back-channel | open `post_logout_redirect_uri`; any JWT accepted as a logout token |
| SAML 2.0 | SP-initiated SSO (Redirect + POST bindings) | skip signature validation; XML signature wrapping |
| SAML 2.0 | IdP-initiated SSO (unsolicited response) | no replay cache; open `RelayState` redirect |
| SAML 2.0 | Single logout (front-channel) | an app keeps its session; unsigned logout requests |
| Advanced OAuth | FAPI 2.0: PAR + DPoP | API ignores the key binding; replayable proofs |
| Advanced OAuth | Token exchange for delegation (RFC 8693) | unrestricted exchange policy |
| Advanced OAuth | CIBA: approve on your phone | no binding message (push approval fatigue) |
| Advanced OAuth | Step-up authentication (RFC 9470) | step-up enforced only in the UI |
| Passwordless | Passkeys: register and sign in (WebAuthn) | a phishing site tries (and fails); no challenge check |
| Enterprise directory | LDAP login: search, then bind | empty password (unauthenticated bind); plain LDAP |
| Enterprise directory | Kerberos: domain logon and file share | Kerberoasting; AS-REP roasting |
| Authorization | What an API checks before it answers (JWT validation, scopes, policy engine) | accept `alg: none`; skip the per-object check (BOLA) |
| Identity lifecycle | Joiner and leaver with SCIM | account disabled but sessions survive |

## Compare two flows

`#/compare/<flow-a>/<flow-b>` shows any two flows side by side. Six prepared comparisons also have a table of differences, and their matching steps are linked, so moving one side moves the other:
SAML vs OIDC, OIDC vs FAPI 2.0, SAML single logout vs OIDC back-channel logout, device code vs CIBA, client credentials vs token exchange, LDAP vs Kerberos.

## Flow builder (for architects)

The builder is its own page, [`/builder/`](https://flowscope.cicinski.dev/builder/): an editor with line numbers and live problems on the left, the full player on the right, and a resizable split between them. Describe your own architecture and get the full player for a demo: explanation levels, checks, decoded artefacts and break-it scenarios. The format is line-based and close to Mermaid:

```text
title: Partner login through our API gateway
actor browser: Browser [browser]
actor portal: Partner portal [app] Relying Party
actor gw: API gateway [service] Policy enforcement

step open: browser -> portal: GET /dashboard
  new: The partner's employee opens our portal.
  check: session cookie present

step api: portal -> gw: GET /orders (access token)
  check: tenant in token matches the orders requested
  artefact jwt: Access token
    | eyJhbGciOi…
    field aud: Our API.

break any-tenant: Gateway skips the tenant check
  change: The gateway validates the token but not which partner it belongs to.
  remove api: tenant in token matches the orders requested
  actor attacker: Other partner [attacker] Valid user, wrong tenant
  outcome: Any partner can read every other partner's orders.
  fix: Enforce the tenant match at the gateway and again in the API.
  after api:
    step atk: attacker -> gw: GET /orders?partner=competitor
```

**Postman export.** *File → Export as Postman collection* turns the flow into a Postman collection (v2.1): one request per HTTP request step, a folder per break-it scenario, one `{{<actor>_base_url}}` variable per host, the expected status code as a test and the example response saved with each request. Non-HTTP steps (Kerberos, LDAP, human actions) are listed as left out. Tests check that every built-in flow exports to a sendable collection (valid header names and values, every host variable defined).

**Postman import.** *New → From a Postman collection* (or dropping the file on the editor) turns a Postman collection (v2.0 or v2.1) into a draft: one actor for the sender and one per host, a request step with the full HTTP message (Postman auth shown as the header it produces) and an answer step per item, from the saved example or the status a test expects. `pm.test` names become checks, JWTs get a decoded artefact, and variables a test script saves for later requests are pointed out. Up to 60 requests. A collection exported by flowscope carries the whole flow in a `flowscope_source` collection variable, so it comes back exactly (including non-HTTP steps and break-it scenarios) unless its requests were edited in Postman, in which case the original is offered alongside.

Arrows: `->` request, `-->` response, `~>` redirect via the browser, `=>` human action. An arrow from an actor to itself is an internal check. The full syntax reference is in the builder, and any built-in flow can be copied into it as a starting point.

- **Privacy:** drafts are stored only in your browser (`localStorage`). Nothing is uploaded.
- **Share:** *Copy share link* puts the whole flow, compressed, in the URL fragment (`#/s/…`), which browsers never send to a server. Shared flows are labelled as written by the sender.
- **Export / import:** a `.flow` text file, or a flow as JSON.
- **Present:** press <kbd>p</kbd> (or *Present*) for a full-width view with larger text and no navigation. <kbd>Esc</kbd> leaves it.

## Run it

```bash
npm install
npm run dev        # http://localhost:5173
npm test           # flow content + artefact tests
npm run build      # static site in dist/
```

The build is a static site with no backend, no tracking and no network access (its Content Security Policy sets `connect-src 'none'`). It works from any sub-path, so it can be hosted on the portfolio site or opened offline.

Keyboard: <kbd>→</kbd>/<kbd>←</kbd> step, <kbd>Space</kbd> play, <kbd>1</kbd>/<kbd>2</kbd>/<kbd>3</kbd> explanation level, <kbd>b</kbd> cycle break-it scenarios, <kbd>p</kbd> presentation mode. Every step has a shareable URL, e.g. `#/oidc-code-pkce/8?break=no-pkce`.

## Deploy (Cloudflare Pages)

The site is a Git-connected Cloudflare Pages project: every push to `main` is built and deployed by Cloudflare (no GitHub Actions needed).

| Setting | Value |
|---|---|
| Project | `flowscope` (`flowscope-d30.pages.dev`) |
| Production branch | `main` |
| Build command | `npm run build` |
| Output directory | `dist` |
| Node version | from `.node-version` (22) |
| Custom domain | `flowscope.cicinski.dev` (CNAME → `flowscope-d30.pages.dev`) |

Security headers (CSP with `connect-src 'none'` and `frame-ancestors 'none'`, HSTS, no referrer) come from [public/_headers](public/_headers).

To check a build exactly as Cloudflare will serve it, headers included:

```bash
npm run build && npx wrangler pages dev dist
```

## Adding a flow

Flows are data, not code. Create `src/flows/<id>.ts` exporting a `Flow` (see [src/model.ts](src/model.ts)) and add it to [src/flows/index.ts](src/flows/index.ts). Text supports `` `code` ``, `**bold**`, `*italic*` and `[[glossary term]]`.

The tests check every flow automatically:

- actors and steps reference each other correctly, and every actor is used;
- every step has a beginner and an engineer explanation;
- every glossary link resolves;
- every sample JWT decodes and **every claim is explained**; every URL parameter is explained;
- break-it scenarios only remove checks that exist (the same structural rules the flow builder shows live, in [src/lib/validate.ts](src/lib/validate.ts));
- every flow survives a round trip through the flow builder's text format;
- the artefacts are real, not just plausible: the PKCE challenge is the SHA-256 of the verifier, the `SAMLRequest` inflates to the AuthnRequest shown, the ID token's `nonce` and `aud` match the authorization request, the SAML response's `InResponseTo` and signature reference match, the SAML logout request inflates correctly, the DPoP key thumbprint and `ath` hash are correct, the WebAuthn `rpIdHash` is SHA-256 of the RP ID and each `clientDataJSON` answers its challenge.

Sample tokens carry a placeholder signature and the UI says so; they are for reading, not for use.

## License

GPL-3.0-or-later, like samlscope.
