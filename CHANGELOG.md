# Changelog

## 1.3.0 (2026-12-03)

### Postman import (flow builder)
- *New → From a Postman collection…*, *File → Import*, or dropping the file on the editor turns a Postman collection (v2.0 / v2.1) into a draft to visualise and present.
- One actor for the sender and one per host (from `{{baseUrl}}`-style variables or hostnames, kind guessed: identity provider or API). A party that is called and also calls others is one actor.
- Each request becomes a request step with the full HTTP message: headers, body (raw, form, multipart, GraphQL), and Postman auth (bearer, basic, API key, OAuth 2.0, inherited from folders and the collection) shown as the header it produces.
- The answer comes from the first saved example, or from the status a test expects. `pm.test` names become the checks; variables a test script saves, and the later requests that use them, are pointed out; JWTs get a decoded artefact.
- Up to 60 requests; an import report explains what was done and what to edit next.
- A collection exported by flowscope carries the whole flow in a `flowscope_source` collection variable (compressed, like a share link), so importing it back restores it exactly: steps that are not HTTP, internal checks, explanations, artefacts and break-it scenarios. Changing base URLs in Postman does not count as an edit. If the requests themselves were edited in Postman, the draft is rebuilt from them and the original flow is offered with one click.

## 1.2.0 (2026-12-03)

### Postman export (flow builder)
- *File → Export as Postman collection* downloads the flow as a Postman collection (v2.1): one request per HTTP request step, with the step's explanation and the receiver's checks as its description.
- A *Flow* folder plus one folder per break-it scenario with HTTP attack steps.
- One `{{<actor>_base_url}}` collection variable per host (taken from the `Host` header), so the collection can be pointed at a test environment.
- The expected status code (from the response that answers the request) becomes a test, redirects are not followed where a 3xx is expected, and the example response is saved with the request.
- Shortened example URLs take their full value from the redirect that led there; shortened header values (`…`) are made sendable and flagged.
- Steps that are not HTTP (Kerberos, LDAP, human actions) are listed as left out.

## 1.1.0 (2026-12-02)

### Flow builder on its own page
- The builder moved out of the viewer to `/builder/`: a full-height workspace with the editor (line numbers, problem lines marked in the margin, a status bar and a problems list you can click) on the left and the live player on the right, with a draggable split.
- Toolbar reorganised: a draft switcher, a *New* menu (blank starter or a copy of any built-in flow), a *File* menu (import, export, duplicate, delete), a *Share* dialog, and the syntax reference as a side panel.
- Presentation mode runs inside the builder (no editor, larger text; `Esc` or the corner button leaves it).
- `Tab` indents in the editor; `Esc` then `Tab` moves focus out, so the editor is not a keyboard trap.
- Old `#/builder/<draft>` links forward to the new page.

### Compare view layout
- Uses the full screen width: the flow sidebar is hidden on Compare (it has its own pickers) and the content is no longer capped at 1180px.
- Diagrams scale to fit their column instead of being clipped (they never scale up; phones still scroll sideways).
- A compact header (title, pickers, prepared comparisons) puts both players above the fold on a 1080p screen; the table of differences moved below the players, with a *Key differences* link to it.

### Navigation
- Section tabs in the top bar on both pages: **Flows · Compare · Flow builder**. The *Tools* entries are gone from the flow sidebar, which now lists only flows. Below 900px the flow picker still offers Compare and the builder.

## 1.0.0 (2026-12-02)

First complete release.

### New flows (18 in total, 29 break-it scenarios)
- **SAML 2.0:** IdP-initiated SSO (break it: no replay cache; open `RelayState` redirect) and front-channel single logout (break it: an app that keeps its session; unsigned logout requests).
- **OpenID Connect logout:** RP-initiated + back-channel (break it: open `post_logout_redirect_uri`; any JWT accepted as a logout token).
- **Advanced OAuth:** FAPI 2.0 with PAR + DPoP (break it: no key binding at the API; replayable proofs), token exchange RFC 8693 (unrestricted exchange policy), CIBA (no binding message / push approval fatigue), step-up RFC 9470 (step-up enforced only in the UI).
- **Passwordless:** passkey registration and sign-in with WebAuthn (a phishing site that fails; no challenge check).
- **Enterprise directory:** LDAP search-and-bind (empty password / unauthenticated bind; plain LDAP) and Kerberos (Kerberoasting; AS-REP roasting).
- The artefacts are verified by tests: the deflated SAML logout request, the DPoP JWK thumbprint and `ath` hash, the WebAuthn `rpIdHash` and challenges, and token claims that match across steps.

### Compare view
- Two flows side by side, with six prepared comparisons (SAML vs OIDC, OIDC vs FAPI 2.0, SAML SLO vs OIDC back-channel logout, device code vs CIBA, client credentials vs token exchange, LDAP vs Kerberos). Each comes with a table of differences, and moving one side moves the other to the matching step.

### Flow builder (for architects)
- Describe your own flow in a short text format close to Mermaid, and get the full player: explanation levels, checks, decoded artefacts and break-it scenarios. The preview is live, and errors are reported with line numbers.
- Start from any built-in flow. Drafts are saved in the browser and can be exported or imported (text or JSON).
- Share links carry the whole flow, compressed, inside the URL fragment, so nothing is uploaded. Shared flows are clearly labelled as written by the sender.
- Presentation mode (`p`) for demos: no navigation, larger text.

### Other
- Social preview image, `theme-color`, and a skip link to the content.
- The "coming soon" list is gone: everything it listed is built.

## 0.1.0 (2026-11-27)

First public version: 8 flows, 12 break-it scenarios.
