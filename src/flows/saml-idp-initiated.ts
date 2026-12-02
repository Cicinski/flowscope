import type { Flow } from "../model";
import { base64 } from "../lib/encode";

/** An unsolicited response: no AuthnRequest came first, so there is no InResponseTo anywhere. */
export const UNSOLICITED_RESPONSE_XML = `<samlp:Response xmlns:samlp="urn:oasis:names:tc:SAML:2.0:protocol" xmlns:saml="urn:oasis:names:tc:SAML:2.0:assertion"
    ID="_r3e8d0f1c" Version="2.0" IssueInstant="2026-11-27T09:40:05Z"
    Destination="https://expenses.example.com/saml/acs">
  <saml:Issuer>https://idp.example.com/saml/metadata</saml:Issuer>
  <samlp:Status><samlp:StatusCode Value="urn:oasis:names:tc:SAML:2.0:status:Success"/></samlp:Status>
  <saml:Assertion ID="_as9c4b2a7e" Version="2.0" IssueInstant="2026-11-27T09:40:05Z">
    <saml:Issuer>https://idp.example.com/saml/metadata</saml:Issuer>
    <ds:Signature xmlns:ds="http://www.w3.org/2000/09/xmldsig#">
      <ds:SignedInfo>
        <ds:CanonicalizationMethod Algorithm="http://www.w3.org/2001/10/xml-exc-c14n#"/>
        <ds:SignatureMethod Algorithm="http://www.w3.org/2001/04/xmldsig-more#rsa-sha256"/>
        <ds:Reference URI="#_as9c4b2a7e">
          <ds:DigestMethod Algorithm="http://www.w3.org/2001/04/xmlenc#sha256"/>
          <ds:DigestValue>example-digest-not-valid=</ds:DigestValue>
        </ds:Reference>
      </ds:SignedInfo>
      <ds:SignatureValue>example-signature-not-valid==</ds:SignatureValue>
    </ds:Signature>
    <saml:Subject>
      <saml:NameID Format="urn:oasis:names:tc:SAML:1.1:nameid-format:emailAddress">jane.doe@example.com</saml:NameID>
      <saml:SubjectConfirmation Method="urn:oasis:names:tc:SAML:2.0:cm:bearer">
        <saml:SubjectConfirmationData Recipient="https://expenses.example.com/saml/acs" NotOnOrAfter="2026-11-27T09:45:05Z"/>
      </saml:SubjectConfirmation>
    </saml:Subject>
    <saml:Conditions NotBefore="2026-11-27T09:40:00Z" NotOnOrAfter="2026-11-27T09:45:05Z">
      <saml:AudienceRestriction><saml:Audience>https://expenses.example.com/saml/metadata</saml:Audience></saml:AudienceRestriction>
    </saml:Conditions>
    <saml:AuthnStatement AuthnInstant="2026-11-27T09:15:10Z" SessionIndex="_sess42">
      <saml:AuthnContext><saml:AuthnContextClassRef>urn:oasis:names:tc:SAML:2.0:ac:classes:PasswordProtectedTransport</saml:AuthnContextClassRef></saml:AuthnContext>
    </saml:AuthnStatement>
    <saml:AttributeStatement>
      <saml:Attribute Name="costCentre"><saml:AttributeValue>CC-4410</saml:AttributeValue></saml:Attribute>
    </saml:AttributeStatement>
  </saml:Assertion>
</samlp:Response>`;

export const samlIdpInitiated: Flow = {
  id: "saml-idp-initiated",
  title: "SAML 2.0 single sign-on (IdP-initiated)",
  category: "SAML 2.0",
  level: "intermediate",
  summary:
    "The user starts at the [[identity provider]]'s app portal and clicks a tile. The IdP sends a signed assertion to the app **without the app having asked for it**. Convenient, but the app loses its main protection against replayed and injected responses.",
  whereYouSeeIt:
    "The Microsoft MyApps / Okta dashboard tiles, intranet \"launch\" links into SaaS tools, and older B2B integrations where a partner portal pushes users into your application.",
  actors: [
    { id: "browser", label: "Browser", kind: "browser" },
    { id: "idp", label: "Corporate IdP", kind: "idp", role: "Identity Provider (IdP)" },
    { id: "sp", label: "Expense app", kind: "app", role: "Service Provider (SP)" },
  ],
  steps: [
    {
      id: "portal",
      from: "browser",
      to: "idp",
      kind: "request",
      label: "GET /apps/expenses (tile click)",
      title: "The user clicks the Expense app tile in the IdP portal",
      explain: {
        new: "The employee is already signed in to the company portal and clicks the **Expenses** tile. Nothing has happened at the Expense app yet: it does not know this user is coming.",
        engineer:
          "The IdP exposes a per-SP launch URL. Okta and Entra ID also accept a `RelayState` on this URL to deep-link into the app afterwards.",
      },
      checks: ["user has a valid IdP session", "user is assigned to the Expense app"],
    },
    {
      id: "build",
      from: "idp",
      to: "idp",
      kind: "internal",
      label: "build + sign Assertion (no request ID)",
      title: "The IdP writes an assertion nobody asked for",
      explain: {
        new: "The IdP writes the same kind of signed note as in normal SAML SSO: who the user is and which app it is for. The difference: there is no request to answer, so the note cannot say \"this answers your request number X\".",
        engineer:
          "The `Response` and `SubjectConfirmationData` carry no `InResponseTo`. Audience, Recipient, `NotOnOrAfter` and the signature are the same as in SP-initiated SSO.",
        security:
          "Without `InResponseTo`, the SP cannot tie the response to a login it started. Any valid, unexpired response that reaches the ACS (stolen, replayed, or pushed into a victim's browser) looks legitimate.",
      },
    },
    {
      id: "post-form",
      from: "idp",
      to: "browser",
      kind: "response",
      label: "200 auto-submit form → Expense ACS",
      title: "The browser carries the assertion to the app",
      explain: {
        new: "Just like SP-initiated SAML, the IdP returns a tiny page with a hidden form that submits itself to the Expense app.",
        engineer: "HTTP-POST [[SAML binding]]: base64 `SAMLResponse` and an optional `RelayState` in hidden fields.",
      },
      artefacts: [
        {
          kind: "http",
          label: "Response body",
          value:
            '<form method="post" action="https://expenses.example.com/saml/acs">\n  <input type="hidden" name="SAMLResponse" value="' +
            base64(UNSOLICITED_RESPONSE_XML).slice(0, 72) +
            '…"/>\n  <input type="hidden" name="RelayState" value="/claims/new"/>\n</form>\n<script>document.forms[0].submit()</script>',
        },
      ],
    },
    {
      id: "acs",
      from: "browser",
      to: "sp",
      kind: "request",
      label: "POST /saml/acs SAMLResponse (unsolicited)",
      title: "The Expense app receives a response it did not ask for",
      explain: {
        new: "The app's [[ACS]] receives a signed SAML response. It has to decide whether to trust it **without** being able to match it to a login it started.",
        engineer: "Base64-decode `SAMLResponse`. Note the absence of `InResponseTo`.",
      },
      artefacts: [
        {
          kind: "xml",
          label: "Decoded SAMLResponse",
          value: UNSOLICITED_RESPONSE_XML,
          fields: {
            "InResponseTo (missing)": "No request was made, so there is nothing to refer to. This is what makes the response *unsolicited*.",
            Destination: "Must be this SP's ACS URL.",
            Audience: "Must be this SP's entity ID, otherwise the assertion was issued for another app.",
            NotOnOrAfter: "Five minutes. The only time limit on replays.",
            "Assertion ID": "`_as9c4b2a7e`. The SP must remember it until `NotOnOrAfter` and refuse to see it twice.",
            SessionIndex: "The IdP session this login belongs to. Used later for single logout.",
          },
        },
      ],
    },
    {
      id: "validate",
      from: "sp",
      to: "sp",
      kind: "internal",
      label: "validate unsolicited response",
      title: "The app validates the response, more strictly than usual",
      explain: {
        new: "The app checks the seal (signature), that the note is for this app and still fresh. Because nobody asked for it, it must also make sure it has **never seen this exact note before**.",
        engineer:
          "Same validation as SP-initiated SSO, minus `InResponseTo`. Compensate with a replay cache of assertion IDs (kept until `NotOnOrAfter`), short validity, and an allowlist for `RelayState`. Many SPs let you disable IdP-initiated SSO per IdP: do it if you do not need it.",
        security:
          "OWASP and the SAML profiles both treat unsolicited responses as higher risk: they enable login CSRF (pushing an attacker's account into the victim's browser) and replay of captured responses.",
      },
      checks: [
        "IdP-initiated SSO is enabled for this IdP",
        "signature covers the Assertion and uses the IdP's certificate from metadata",
        "Issuer is the trusted IdP",
        "Audience is this SP and Destination / Recipient is this ACS",
        "NotOnOrAfter has not passed",
        "assertion ID not seen before (replay cache)",
        "RelayState is a relative path on this site",
      ],
    },
    {
      id: "session",
      from: "sp",
      to: "sp",
      kind: "internal",
      label: "create session (jane.doe)",
      title: "The app creates a local session",
      explain: {
        new: "Satisfied, the app creates its own [[session]] for Jane. From now on it uses its own cookie; it does not ask the IdP again until that session ends.",
        engineer: "Store `NameID` and `SessionIndex` with the session: single logout needs both.",
      },
    },
    {
      id: "redirect",
      from: "sp",
      to: "browser",
      kind: "redirect",
      label: "302 /claims/new + Set-Cookie",
      title: "The user lands in the app, already signed in",
      explain: {
        new: "The app sends the browser to the page named in `RelayState`, with its session cookie. The user never saw a login screen.",
        engineer: "Redirect to the validated `RelayState`; never redirect to an absolute URL taken from it.",
      },
      artefacts: [
        {
          kind: "http",
          label: "Response",
          value: "HTTP/1.1 302 Found\nLocation: /claims/new\nSet-Cookie: exp_session=Q2x5…; Secure; HttpOnly; SameSite=Lax; Path=/",
        },
      ],
    },
  ],
  breaks: [
    {
      id: "no-replay-cache",
      title: "No replay cache for unsolicited responses",
      change: "The app checks the signature and expiry but does not remember which assertions it has already accepted.",
      removeChecks: { validate: ["assertion ID not seen before (replay cache)"] },
      extraActors: [{ id: "attacker", label: "Attacker", role: "Has a copy of the POST", kind: "attacker" }],
      insert: [
        {
          after: "redirect",
          steps: [
            {
              id: "atk-capture",
              from: "attacker",
              to: "attacker",
              kind: "internal",
              label: "copy SAMLResponse from HAR / proxy log",
              title: "The attacker gets hold of the posted response",
              explain: {
                new: "A copy of the form post ends up somewhere it should not: a support ticket with a browser HAR file, a TLS-inspecting proxy's log, or a shared computer's browser history.",
                engineer: "The whole `SAMLResponse` value is a bearer credential for its validity window (5 minutes here, sometimes hours in misconfigured IdPs).",
              },
            },
            {
              id: "atk-replay",
              from: "attacker",
              to: "sp",
              kind: "request",
              label: "POST /saml/acs (same SAMLResponse)",
              title: "The attacker replays it at the ACS",
              explain: {
                new: "The attacker posts the exact same response to the Expense app. Signature valid, still within its five minutes, no request ID to compare: the app logs the attacker in as Jane.",
                engineer: "Without `InResponseTo` and without a replay cache, nothing distinguishes the replay from the original.",
              },
            },
          ],
        },
      ],
      outcome: "Anyone who sees a valid response within its lifetime can become that user. SP-initiated SSO would have rejected it, because the replay would not match a pending request ID.",
      fix: "Keep a replay cache of assertion IDs until their `NotOnOrAfter`, keep validity short, and disable IdP-initiated SSO when users can start at the app instead. Treat HAR files as secrets.",
      refs: [
        { label: "SAML 2.0 Profiles §4.1.4.5 (replay)", url: "https://docs.oasis-open.org/security/saml/v2.0/saml-profiles-2.0-os.pdf" },
        { label: "OWASP SAML Security Cheat Sheet", url: "https://cheatsheetseries.owasp.org/cheatsheets/SAML_Security_Cheat_Sheet.html" },
      ],
    },
    {
      id: "open-relaystate",
      title: "RelayState is followed blindly (open redirect)",
      change: "The app redirects to whatever URL arrives in `RelayState`, including other websites.",
      removeChecks: { validate: ["RelayState is a relative path on this site"] },
      extraActors: [{ id: "attacker", label: "Phishing site", role: "expenses-example.net", kind: "attacker" }],
      insert: [
        {
          after: "@start",
          steps: [
            {
              id: "atk-link",
              from: "attacker",
              to: "browser",
              kind: "redirect",
              label: "email link: IdP launch URL + RelayState=https://expenses-example.net",
              title: "The victim receives a link to the real IdP",
              explain: {
                new: "The attacker emails a link that really points to the company's identity provider, so it passes every \"check the link\" training. Hidden in it is a `RelayState` pointing at the attacker's lookalike site.",
                engineer: "`https://idp.example.com/apps/expenses?RelayState=https%3A%2F%2Fexpenses-example.net%2Freauth`",
              },
            },
          ],
        },
        {
          after: "redirect",
          steps: [
            {
              id: "atk-land",
              from: "browser",
              to: "attacker",
              kind: "request",
              label: "GET https://expenses-example.net/reauth",
              title: "After a real login, the app forwards the user to the attacker",
              explain: {
                new: "The real Expense app sends the user on to the lookalike site, which says \"session expired, please re-enter your password\". The user just came from the real IdP, so they trust it.",
                engineer: "The SP issued `Location: https://expenses-example.net/reauth` from an unvalidated `RelayState`.",
              },
            },
          ],
        },
      ],
      outcome: "A phishing page reached through the company's real identity provider and real application. Users and mail filters both see trusted domains.",
      fix: "Treat `RelayState` as untrusted input: accept only relative paths on your own site, or an opaque key into server-side state.",
      refs: [{ label: "OWASP Unvalidated Redirects", url: "https://cheatsheetseries.owasp.org/cheatsheets/Unvalidated_Redirects_and_Forwards_Cheat_Sheet.html" }],
    },
  ],
  refs: [
    { label: "SAML 2.0 Profiles §4.1.5 (unsolicited responses)", url: "https://docs.oasis-open.org/security/saml/v2.0/saml-profiles-2.0-os.pdf" },
    { label: "SAML 2.0 Bindings", url: "https://docs.oasis-open.org/security/saml/v2.0/saml-bindings-2.0-os.pdf" },
  ],
};
