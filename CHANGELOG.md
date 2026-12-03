# Changelog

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
