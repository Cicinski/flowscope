import type { Flow } from "../model";
import { base64 } from "../lib/encode";

export const AUTHN_REQUEST_XML =
  '<samlp:AuthnRequest xmlns:samlp="urn:oasis:names:tc:SAML:2.0:protocol" xmlns:saml="urn:oasis:names:tc:SAML:2.0:assertion" ID="_a7f3c9e1b2d84f60" Version="2.0" IssueInstant="2026-11-27T09:15:00Z" Destination="https://idp.example.com/saml/sso" AssertionConsumerServiceURL="https://hr.example.com/saml/acs" ProtocolBinding="urn:oasis:names:tc:SAML:2.0:bindings:HTTP-POST"><saml:Issuer>https://hr.example.com/saml/metadata</saml:Issuer><samlp:NameIDPolicy Format="urn:oasis:names:tc:SAML:1.1:nameid-format:emailAddress" AllowCreate="true"/></samlp:AuthnRequest>';

/** DEFLATE (raw) + base64 of AUTHN_REQUEST_XML, as the HTTP-Redirect binding requires. Verified in tests. */
export const AUTHN_REQUEST_DEFLATED =
  "fZJbT8JAEIX/SrPvvaogm7ZJhRhJUBuoPvhilnaQTfZSd6aK/95SNGKMvM6cb885mU1RaNXyoqOtWcJrB0jeTiuDfFhkrHOGW4ESuREakFPNV8XtgidBxFtnydZWsSPkNCEQwZG0hnnzWcaexXhzVk8gXifN5flmFDHvERz2+4z18l6E2MHcIAlD/ShKRn4c+8m4iiY8vuBR9MS8WZ9ZGkEDtSVqkYehbNoAdkK3CoLa6nAfLUS0zCu+I0ytwU6DW4F7kzU8LBc/+Nb9pUWNzCu/Kl9J00jzcrrt+iBCflNVpV/eryqWp/u3+NDL5afsNJBoBIk0PCbSw73ueq/5rLRK1h/etXVa0P9R4iAeJrLxN4OUgxZSFU3jAPtOhVL2fepAEGSMXAcszA+uvz9G/gk=";

export const SAML_RESPONSE_XML = `<samlp:Response xmlns:samlp="urn:oasis:names:tc:SAML:2.0:protocol" xmlns:saml="urn:oasis:names:tc:SAML:2.0:assertion"
    ID="_r91c2f0a" InResponseTo="_a7f3c9e1b2d84f60" Version="2.0" IssueInstant="2026-11-27T09:15:20Z"
    Destination="https://hr.example.com/saml/acs">
  <saml:Issuer>https://idp.example.com/saml/metadata</saml:Issuer>
  <samlp:Status><samlp:StatusCode Value="urn:oasis:names:tc:SAML:2.0:status:Success"/></samlp:Status>
  <saml:Assertion ID="_as5d7e8b" Version="2.0" IssueInstant="2026-11-27T09:15:20Z">
    <saml:Issuer>https://idp.example.com/saml/metadata</saml:Issuer>
    <ds:Signature xmlns:ds="http://www.w3.org/2000/09/xmldsig#">
      <ds:SignedInfo>
        <ds:CanonicalizationMethod Algorithm="http://www.w3.org/2001/10/xml-exc-c14n#"/>
        <ds:SignatureMethod Algorithm="http://www.w3.org/2001/04/xmldsig-more#rsa-sha256"/>
        <ds:Reference URI="#_as5d7e8b">
          <ds:DigestMethod Algorithm="http://www.w3.org/2001/04/xmlenc#sha256"/>
          <ds:DigestValue>example-digest-not-valid=</ds:DigestValue>
        </ds:Reference>
      </ds:SignedInfo>
      <ds:SignatureValue>example-signature-not-valid==</ds:SignatureValue>
    </ds:Signature>
    <saml:Subject>
      <saml:NameID Format="urn:oasis:names:tc:SAML:1.1:nameid-format:emailAddress">jane.doe@example.com</saml:NameID>
      <saml:SubjectConfirmation Method="urn:oasis:names:tc:SAML:2.0:cm:bearer">
        <saml:SubjectConfirmationData InResponseTo="_a7f3c9e1b2d84f60" Recipient="https://hr.example.com/saml/acs" NotOnOrAfter="2026-11-27T09:20:20Z"/>
      </saml:SubjectConfirmation>
    </saml:Subject>
    <saml:Conditions NotBefore="2026-11-27T09:15:15Z" NotOnOrAfter="2026-11-27T09:20:20Z">
      <saml:AudienceRestriction><saml:Audience>https://hr.example.com/saml/metadata</saml:Audience></saml:AudienceRestriction>
    </saml:Conditions>
    <saml:AuthnStatement AuthnInstant="2026-11-27T09:15:10Z" SessionIndex="_sess42">
      <saml:AuthnContext><saml:AuthnContextClassRef>urn:oasis:names:tc:SAML:2.0:ac:classes:PasswordProtectedTransport</saml:AuthnContextClassRef></saml:AuthnContext>
    </saml:AuthnStatement>
    <saml:AttributeStatement>
      <saml:Attribute Name="department"><saml:AttributeValue>Finance</saml:AttributeValue></saml:Attribute>
      <saml:Attribute Name="groups"><saml:AttributeValue>hr-portal-users</saml:AttributeValue></saml:Attribute>
    </saml:AttributeStatement>
  </saml:Assertion>
</samlp:Response>`;

export const samlSpInitiated: Flow = {
  id: "saml-sp-initiated",
  title: "SAML 2.0 single sign-on (SP-initiated)",
  category: "SAML 2.0",
  level: "intermediate",
  summary:
    "The older XML-based federation standard, still everywhere in enterprises. The app ([[service provider]]) sends the user to the company's [[identity provider]], which sends back a signed XML **assertion** saying who the user is.",
  whereYouSeeIt:
    "Corporate SSO into SaaS tools (Salesforce, Workday, ServiceNow), Entra ID / ADFS / Okta enterprise apps, B2B federation between companies. Debug it with samlscope.",
  actors: [
    { id: "browser", label: "Browser", kind: "browser" },
    { id: "sp", label: "HR portal", kind: "app", role: "Service Provider (SP)" },
    { id: "idp", label: "Corporate IdP", kind: "idp", role: "Identity Provider (IdP)" },
  ],
  steps: [
    {
      id: "visit",
      from: "browser",
      to: "sp",
      kind: "request",
      label: "GET /payslips",
      title: "The user opens the HR portal",
      explain: {
        new: "The employee opens the HR portal. It has no session for them and does not hold passwords: their company's identity provider does.",
        engineer: "No SP session. The SP picks the IdP (single IdP, email domain discovery or an IdP picker) and starts SSO.",
      },
    },
    {
      id: "build-request",
      from: "sp",
      to: "sp",
      kind: "internal",
      label: "build AuthnRequest, remember ID",
      title: "The SP writes an authentication request",
      explain: {
        new: "The portal writes a short XML note: \"please authenticate this user and send the answer to this address\". It gives the note a unique ID and remembers it.",
        engineer:
          "`<AuthnRequest>` with a unique `ID`, `IssueInstant`, `Issuer` (the SP's entity ID) and `AssertionConsumerServiceURL`. Store the ID to check `InResponseTo` later. `RelayState` carries the original URL.",
        security:
          "Remembering the request ID lets the SP reject unsolicited or replayed responses. IdP-initiated SSO has no request, which is why it is riskier.",
      },
      artefacts: [{ kind: "xml", label: "AuthnRequest", value: AUTHN_REQUEST_XML }],
    },
    {
      id: "redirect",
      from: "sp",
      to: "browser",
      kind: "redirect",
      label: "302 → IdP ?SAMLRequest=…",
      title: "HTTP-Redirect binding: the request rides in the URL",
      explain: {
        new: "XML is too long and awkward for a URL, so it is compressed and encoded first. The browser is then redirected to the identity provider with it.",
        engineer:
          "[[SAML binding]] HTTP-Redirect: raw DEFLATE → base64 → URL-encode into `SAMLRequest`. If requests are signed, the signature goes in separate `SigAlg` and `Signature` query parameters.",
      },
      artefacts: [
        {
          kind: "url",
          label: "Location header",
          value:
            "https://idp.example.com/saml/sso?SAMLRequest=" +
            encodeURIComponent(AUTHN_REQUEST_DEFLATED) +
            "&RelayState=%2Fpayslips",
          fields: {
            SAMLRequest: "DEFLATE-compressed, base64-encoded AuthnRequest (the XML in the previous step).",
            RelayState: "Opaque value the IdP returns unchanged: here, where to send the user afterwards.",
          },
        },
      ],
    },
    {
      id: "idp-receive",
      from: "browser",
      to: "idp",
      kind: "request",
      label: "GET /saml/sso?SAMLRequest…",
      title: "The IdP decodes and checks the request",
      explain: {
        new: "The identity provider unpacks the note and checks it comes from an application it has a trust relationship with, and that the return address is one it knows.",
        engineer:
          "Inflate, parse, look up `Issuer` in the configured SP [[metadata]]; the ACS URL must be one listed there. Verify the request signature if the SP signs requests.",
      },
      checks: ["Issuer is a known SP (metadata)", "ACS URL is listed in that SP's metadata"],
    },
    {
      id: "authn",
      from: "browser",
      to: "idp",
      kind: "request",
      label: "POST /login (password + MFA)",
      title: "The employee logs in at the IdP",
      explain: {
        new: "The employee logs in with their company account. If they already have a session at the IdP today, this step is skipped: that is the \"single\" in single sign-on.",
        engineer: "Existing IdP session is reused unless the request has `ForceAuthn=\"true\"` or asks for a stronger `RequestedAuthnContext`.",
      },
      checks: ["credentials and MFA are valid", "user is allowed to use this SP"],
    },
    {
      id: "build-response",
      from: "idp",
      to: "idp",
      kind: "internal",
      label: "build + sign Assertion",
      title: "The IdP writes and signs the assertion",
      explain: {
        new: "The IdP writes the answer: who the user is, for which application, valid for a few minutes. It signs it with its private key, like a notary's seal.",
        engineer:
          "`<Assertion>` with `Subject/NameID`, `SubjectConfirmationData` (`InResponseTo`, `Recipient`, `NotOnOrAfter`), `Conditions` with `AudienceRestriction`, `AuthnStatement` and attributes. Signed with XML-DSig (enveloped signature referencing the assertion's `ID`).",
      },
    },
    {
      id: "post-form",
      from: "idp",
      to: "browser",
      kind: "response",
      label: "200 auto-submit form SAMLResponse",
      title: "HTTP-POST binding: the response goes back through the browser",
      explain: {
        new: "The answer is too big for a URL, so the IdP sends the browser a tiny web page with a hidden form that submits itself to the HR portal.",
        engineer: "HTTP-POST binding: base64 (no compression) in a hidden `SAMLResponse` field, plus `RelayState`, auto-submitted by JavaScript.",
        security:
          "The browser (and so the user, or malware on their device) can see and modify the response. That is why everything depends on the SP validating the signature correctly.",
      },
      artefacts: [
        {
          kind: "http",
          label: "Response body",
          value:
            '<form method="post" action="https://hr.example.com/saml/acs">\n  <input type="hidden" name="SAMLResponse" value="' +
            base64(SAML_RESPONSE_XML).slice(0, 72) +
            '…"/>\n  <input type="hidden" name="RelayState" value="/payslips"/>\n</form>\n<script>document.forms[0].submit()</script>',
        },
      ],
    },
    {
      id: "acs",
      from: "browser",
      to: "sp",
      kind: "request",
      label: "POST /saml/acs SAMLResponse",
      title: "The SP receives the response at its ACS",
      explain: {
        new: "The browser delivers the signed answer to the portal's assertion consumer service ([[ACS]]): the endpoint whose only job is to receive and check SAML responses.",
        engineer: "Base64-decode `SAMLResponse` to get the XML below.",
      },
      artefacts: [
        {
          kind: "xml",
          label: "Decoded SAMLResponse",
          value: SAML_RESPONSE_XML,
          fields: {
            InResponseTo: "Must equal the ID of the AuthnRequest the SP sent (`_a7f3c9e1b2d84f60`).",
            Destination: "Must be this SP's ACS URL.",
            Issuer: "The IdP's entity ID; selects which certificate to verify with.",
            "ds:Reference URI": "Which element the signature covers. The SP must use **that** assertion, not another one.",
            NameID: "The user identifier the IdP chose to send.",
            Recipient: "Must equal this ACS URL.",
            NotOnOrAfter: "Expiry. Usually only a few minutes.",
            Audience: "Must equal this SP's entity ID.",
            SessionIndex: "Identifies the IdP session, used by single logout.",
            Attribute: "Extra user data (department, groups) the SP can use for authorization.",
          },
        },
      ],
    },
    {
      id: "validate",
      from: "sp",
      to: "sp",
      kind: "internal",
      label: "verify signature + conditions",
      title: "The SP validates the assertion: the critical step",
      explain: {
        new: "The portal checks the seal with the IdP's public certificate, checks the answer is for *this* portal, *this* request and *now*, and that it has not been used before.",
        engineer:
          "Verify the XML signature with the IdP certificate from metadata (not from the message). Use only the element the signature reference points to. Then check `Issuer`, `Audience`, `Recipient`, `InResponseTo`, time window (small clock skew), and cache the assertion `ID` until it expires.",
        security:
          "Most real SAML breaches happen here: unsigned assertions accepted, signature checked on one element but data read from another ([[XSW]]), the certificate taken from the message, or comments in `NameID` truncating the value.",
      },
      checks: [
        "signature is valid with the IdP certificate from metadata",
        "the signed element is the assertion being used (no XSW)",
        "Audience equals our entity ID",
        "Recipient and Destination equal our ACS URL",
        "InResponseTo matches a request we sent",
        "NotBefore / NotOnOrAfter window is valid",
        "assertion ID has not been seen before (replay)",
      ],
      refs: [{ label: "SAML 2.0 Profiles §4.1.4.3", url: "https://docs.oasis-open.org/security/saml/v2.0/saml-profiles-2.0-os.pdf" }],
    },
    {
      id: "session",
      from: "sp",
      to: "browser",
      kind: "redirect",
      label: "302 /payslips + Set-Cookie",
      title: "The SP logs the user in",
      explain: {
        new: "Everything checks out, so the portal creates its own session and sends the user to the page they wanted (from `RelayState`).",
        engineer: "Map `NameID` (or a stable attribute) to the local account, create the SP session, store `SessionIndex` for single logout, redirect to a **validated** relative `RelayState`.",
        security: "Redirecting to an unvalidated `RelayState` is an open redirect, useful for phishing.",
      },
    },
  ],
  breaks: [
    {
      id: "no-signature",
      title: "Skip signature validation",
      change: "The SP parses the assertion but does not verify the XML signature.",
      removeChecks: {
        validate: ["signature is valid with the IdP certificate from metadata", "the signed element is the assertion being used (no XSW)"],
      },
      extraActors: [{ id: "attacker", label: "Attacker", kind: "attacker" }],
      insert: [
        {
          after: "post-form",
          steps: [
            {
              id: "atk-edit",
              from: "attacker",
              to: "browser",
              kind: "request",
              label: "edits NameID → ceo@example.com",
              title: "The attacker edits the response in their own browser",
              attack: true,
              explain: {
                new: "The response passes through the browser, so the attacker (logged in as themselves) changes the user name to the CEO's and adds an admin group, using browser dev tools or a proxy.",
                engineer: "Decode, modify `NameID` and attributes, re-encode, submit. The signature is now invalid, but nobody checks it.",
              },
            },
          ],
        },
      ],
      outcome: "The attacker is logged in as any user they like, including administrators. Full authentication bypass.",
      fix: "Always verify the signature against the IdP certificate from trusted metadata, require signed assertions, and use a maintained SAML library rather than hand-written XML handling.",
    },
    {
      id: "xsw",
      title: "XML Signature Wrapping (XSW)",
      change: "The SP checks that **a** valid signature exists, but then reads the user from the first `<Assertion>` it finds.",
      removeChecks: { validate: ["the signed element is the assertion being used (no XSW)"] },
      extraActors: [{ id: "attacker", label: "Attacker", kind: "attacker" }],
      insert: [
        {
          after: "post-form",
          steps: [
            {
              id: "atk-wrap",
              from: "attacker",
              to: "browser",
              kind: "request",
              label: "inserts forged Assertion before the signed one",
              title: "The attacker wraps a forged assertion around the real one",
              attack: true,
              explain: {
                new: "The attacker keeps the genuine signed assertion (so the signature still checks out) but adds a second, fake assertion earlier in the document. The SP checks the real one and uses the fake one.",
                engineer:
                  "Signature verification resolves `Reference URI=\"#_as5d7e8b\"` and succeeds; business logic does `getElementsByTagName('Assertion')[0]`, which is the forged one with a different ID.",
              },
            },
          ],
        },
      ],
      outcome: "Same as no signature at all: the attacker chooses who they are, while the logs say \"signature valid\".",
      fix: "Use only the exact element the verified signature references (by ID, after schema validation), reject documents with more than one assertion, and keep the SAML library patched.",
      refs: [{ label: "On Breaking SAML (USENIX Security 2012)", url: "https://www.usenix.org/conference/usenixsecurity12/technical-sessions/presentation/somorovsky" }],
    },
  ],
  refs: [
    { label: "SAML 2.0 Technical Overview", url: "https://docs.oasis-open.org/security/saml/Post2.0/sstc-saml-tech-overview-2.0.html" },
    { label: "OWASP SAML Security Cheat Sheet", url: "https://cheatsheetseries.owasp.org/cheatsheets/SAML_Security_Cheat_Sheet.html" },
  ],
};
