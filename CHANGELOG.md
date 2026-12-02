# Changelog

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
