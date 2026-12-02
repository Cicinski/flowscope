import type { Flow } from "../model";

export const kerberos: Flow = {
  id: "kerberos",
  title: "Kerberos: Windows domain logon and file share access",
  category: "Enterprise directory",
  level: "advanced",
  summary:
    "How Active Directory signs people in. The user proves their password **once** to the domain controller and gets a ticket-granting ticket ([[TGT]]). From then on, they get a separate, short-lived ticket for each service, and no password ever crosses the network.",
  whereYouSeeIt:
    "Every Windows domain logon, file shares, SQL Server, IIS with integrated authentication, Linux joined to AD, Hadoop. Also the target of the most common internal attacks (Kerberoasting, pass-the-ticket, golden tickets).",
  actors: [
    { id: "user", label: "Jane", kind: "user" },
    { id: "laptop", label: "Jane's laptop", kind: "device", role: "Kerberos client" },
    { id: "kdc", label: "Domain controller", kind: "idp", role: "KDC (AS + TGS)" },
    { id: "fs", label: "File server fs01", kind: "service", role: "Service (cifs/fs01)" },
  ],
  steps: [
    {
      id: "logon",
      from: "user",
      to: "laptop",
      kind: "human",
      label: "Ctrl+Alt+Del, password",
      title: "Jane signs in to her Windows laptop",
      explain: {
        new: "Jane types her domain password at the Windows sign-in screen. The password is going to prove her identity without ever being sent anywhere.",
        engineer: "LSASS derives the user's long-term key from the password: AES256 = PBKDF2(password, salt = REALM + username, 4096 iterations). The RC4 key is simply the NT hash.",
      },
    },
    {
      id: "derive",
      from: "laptop",
      to: "laptop",
      kind: "internal",
      label: "derive key, encrypt timestamp",
      title: "The laptop turns the password into a key",
      explain: {
        new: "The laptop turns the password into a secret key and uses it to lock the current time. Only someone who knows the password can do that.",
        engineer: "Pre-authentication data `PA-ENC-TIMESTAMP`: the current time encrypted with the user's key.",
      },
    },
    {
      id: "as-req",
      from: "laptop",
      to: "kdc",
      kind: "request",
      label: "AS-REQ (PA-ENC-TIMESTAMP) port 88",
      title: "AS-REQ: \"I am Jane, here is proof\"",
      explain: {
        new: "The laptop tells the domain controller: \"I am jane, here is the current time locked with my key\".",
        engineer: "Kerberos AS exchange (RFC 4120 §3.1) to the [[KDC]]'s authentication service, UDP/TCP 88.",
      },
      artefacts: [
        {
          kind: "text",
          label: "AS-REQ (simplified)",
          value: "AS-REQ\n  cname    jane\n  realm    CORP.EXAMPLE.COM\n  sname    krbtgt/CORP.EXAMPLE.COM\n  etypes   aes256-cts-hmac-sha1-96, aes128-cts-hmac-sha1-96\n  padata   PA-ENC-TIMESTAMP { enc(user key, 2026-11-27T08:01:12Z) }",
          fields: {
            cname: "Client principal name.",
            sname: "The ticket-granting service: Jane wants a TGT.",
            etypes: "Encryption types the client supports. Modern domains disable RC4.",
            padata: "Pre-authentication: proves knowledge of the password before the KDC hands anything out.",
          },
        },
      ],
    },
    {
      id: "as-check",
      from: "kdc",
      to: "kdc",
      kind: "internal",
      label: "decrypt timestamp with Jane's key",
      title: "The domain controller checks the proof",
      explain: {
        new: "The domain controller knows Jane's key too (it stores it). If the locked time unlocks and is recent, the password was right.",
        engineer: "Decrypt with the stored key; reject if clock skew > 5 minutes. Failures increment `badPwdCount` (lockout policy).",
      },
      checks: [
        "account exists, is enabled and not locked",
        "pre-authentication required (encrypted timestamp)",
        "timestamp decrypts with the user's key",
        "clock skew under 5 minutes",
      ],
    },
    {
      id: "as-rep",
      from: "kdc",
      to: "laptop",
      kind: "response",
      label: "AS-REP: TGT + session key",
      title: "AS-REP: Jane gets her ticket-granting ticket",
      explain: {
        new: "The domain controller hands back a ticket-granting ticket: like a festival wristband, it does not open any door itself, but shows you may ask for door tickets for the next 10 hours.",
        engineer: "The [[TGT]] is encrypted with the `krbtgt` account's key, so the client cannot read or modify it. The session key comes back encrypted with the user's key.",
        security: "Whoever has the `krbtgt` key can forge TGTs for anyone: the *golden ticket*. Rotate it twice after a domain compromise.",
      },
      artefacts: [
        {
          kind: "text",
          label: "AS-REP (simplified)",
          value: "AS-REP\n  ticket   enc(krbtgt key, { jane, session key K1, PAC: groups, valid 10h })\n  enc-part enc(user key, { session key K1, endtime 18:01 })",
          fields: {
            ticket: "The TGT. Opaque to the client.",
            PAC: "Privilege Attribute Certificate: Jane's SID and group SIDs, signed by the KDC. Services use it for authorization.",
            "enc-part": "The session key for talking to the KDC, readable only with Jane's key.",
          },
        },
      ],
    },
    {
      id: "open-share",
      from: "user",
      to: "laptop",
      kind: "human",
      label: "opens \\\\fs01\\finance",
      title: "Later, Jane opens a file share",
      explain: {
        new: "Jane opens the Finance share. She is not asked for a password: the laptop handles it with tickets.",
        engineer: "The SMB client needs a service ticket for the SPN `cifs/fs01.corp.example.com`.",
      },
    },
    {
      id: "tgs-req",
      from: "laptop",
      to: "kdc",
      kind: "request",
      label: "TGS-REQ: TGT + authenticator, SPN cifs/fs01",
      title: "TGS-REQ: \"I have a TGT, I need a ticket for fs01\"",
      explain: {
        new: "The laptop shows its wristband (TGT) and asks for a ticket for the file server.",
        engineer: "Includes a fresh authenticator (timestamp encrypted with session key K1) so a copied TGT alone is not enough.",
      },
      artefacts: [
        {
          kind: "text",
          label: "TGS-REQ (simplified)",
          value: "TGS-REQ\n  padata   PA-TGS-REQ { TGT, authenticator enc(K1, { jane, 2026-11-27T09:20:03Z }) }\n  sname    cifs/fs01.corp.example.com\n  etypes   aes256-cts-hmac-sha1-96",
          fields: { sname: "Service principal name ([[SPN]]) of the file server.", authenticator: "Proves the client holds the session key K1, right now." },
        },
      ],
    },
    {
      id: "tgs-check",
      from: "kdc",
      to: "kdc",
      kind: "internal",
      label: "decrypt TGT, find SPN owner, issue ticket",
      title: "The domain controller issues a service ticket",
      explain: {
        new: "The domain controller checks the wristband is genuine, finds which account runs the file server, and writes a ticket that only the file server can open.",
        engineer: "Decrypt TGT with `krbtgt`, authenticator with K1. Look up the SPN's account; encrypt the ticket with **that account's** key. Copy the PAC.",
      },
      checks: [
        "TGT decrypts with the krbtgt key and is not expired",
        "authenticator is fresh and decrypts with the session key",
        "SPN belongs to exactly one account",
        "service account key is AES (RC4 disabled)",
      ],
    },
    {
      id: "tgs-rep",
      from: "kdc",
      to: "laptop",
      kind: "response",
      label: "TGS-REP: service ticket for fs01",
      title: "TGS-REP: Jane's laptop gets a ticket for fs01",
      explain: {
        new: "The laptop now holds a ticket for the file server. It cannot read it: it is locked with the file server's own key.",
        engineer: "Service ticket enc(fs01 key, { jane, K2, PAC }) plus K2 encrypted with K1.",
        security: "Any domain user can request a ticket for any SPN, and it is encrypted with the service account's password-derived key. That is what Kerberoasting exploits.",
      },
    },
    {
      id: "ap-req",
      from: "laptop",
      to: "fs",
      kind: "request",
      label: "SMB session setup: AP-REQ (ticket + authenticator)",
      title: "AP-REQ: the laptop presents the ticket to fs01",
      explain: {
        new: "The laptop hands the ticket to the file server, plus a freshly locked timestamp to prove it is the rightful holder.",
        engineer: "AP-REQ inside SPNEGO in the SMB2 SESSION_SETUP. The file server never contacts the domain controller to validate it.",
      },
    },
    {
      id: "ap-check",
      from: "fs",
      to: "fs",
      kind: "internal",
      label: "decrypt ticket with own key, read PAC",
      title: "The file server opens the ticket and checks groups",
      explain: {
        new: "The file server unlocks the ticket with its own key, sees it is Jane and which groups she is in, and checks the Finance folder's permissions.",
        engineer: "Decrypt with the service key, then the authenticator with K2; replay cache; authorization from PAC group SIDs against the share and NTFS ACLs.",
      },
      checks: [
        "ticket decrypts with the service's own key and is not expired",
        "authenticator decrypts with the ticket's session key and is fresh",
        "authenticator not replayed",
        "PAC groups grant access to \\\\fs01\\finance",
      ],
    },
    {
      id: "ap-rep",
      from: "fs",
      to: "laptop",
      kind: "response",
      label: "AP-REP (mutual authentication)",
      title: "The file server proves itself back",
      explain: {
        new: "The file server answers with proof that it could open the ticket, so the laptop knows it is talking to the real fs01, not an impostor.",
        engineer: "Mutual authentication: the AP-REP contains the authenticator's timestamp encrypted with K2. SMB signing keys derive from the session key.",
      },
    },
  ],
  breaks: [
    {
      id: "kerberoasting",
      title: "Kerberoasting a service account",
      change: "An old SQL Server service account has an SPN, a human-chosen password from 2014, and still allows RC4.",
      removeChecks: { "tgs-check": ["service account key is AES (RC4 disabled)"] },
      extraActors: [{ id: "attacker", label: "Any domain user", role: "Phished intern account", kind: "attacker" }],
      insert: [
        {
          after: "ap-rep",
          steps: [
            {
              id: "atk-tgs",
              from: "attacker",
              to: "kdc",
              kind: "request",
              label: "TGS-REQ sname=MSSQLSvc/sql01 etype=rc4-hmac",
              title: "The attacker asks for a ticket to the SQL server",
              explain: {
                new: "With any ordinary domain account (a phished intern is enough), the attacker asks for a ticket to the old SQL server. This is normal Kerberos: anyone may ask.",
                engineer: "`GetUserSPNs` / Rubeus `kerberoast`. Requesting RC4 makes cracking far faster.",
              },
            },
            {
              id: "atk-tgs-rep",
              from: "kdc",
              to: "attacker",
              kind: "response",
              label: "service ticket enc(RC4 key of svc-sql)",
              title: "The ticket is encrypted with the service account's password",
              explain: {
                new: "The ticket comes back locked with a key made from the SQL service account's password.",
                engineer: "Event 4769 with ticket encryption type 0x17 (RC4) is the detection signal.",
              },
            },
            {
              id: "atk-crack",
              from: "attacker",
              to: "attacker",
              kind: "internal",
              label: "hashcat -m 13100 → \"Summer2014!\"",
              title: "The attacker cracks it offline",
              explain: {
                new: "Away from the network, where no lockout applies, the attacker tries billions of passwords per second until one unlocks the ticket.",
                engineer: "Offline brute force; no failed logons are ever recorded. Service accounts are often Domain Admins or local admin everywhere.",
              },
            },
          ],
        },
      ],
      outcome: "The service account's password, often with very wide privileges, recovered without a single failed logon in the logs.",
      fix: "Use group managed service accounts (gMSA: 120-character random passwords rotated automatically), disable RC4, give service accounts least privilege, and alert on RC4 service ticket requests and honeypot SPNs.",
      refs: [{ label: "MITRE ATT&CK T1558.003 (Kerberoasting)", url: "https://attack.mitre.org/techniques/T1558/003/" }],
    },
    {
      id: "asrep-roasting",
      title: "AS-REP roasting: pre-authentication disabled",
      change: "A user account has \"Do not require Kerberos pre-authentication\" ticked (often left over from an old Unix integration).",
      removeChecks: { "as-check": ["pre-authentication required (encrypted timestamp)"] },
      extraActors: [{ id: "attacker", label: "Network attacker", role: "No account needed", kind: "attacker" }],
      insert: [
        {
          after: "ap-rep",
          steps: [
            {
              id: "atk-asreq",
              from: "attacker",
              to: "kdc",
              kind: "request",
              label: "AS-REQ cname=jane (no pre-auth)",
              title: "The attacker asks for Jane's TGT without any proof",
              explain: {
                new: "Without pre-authentication, the domain controller answers anyone who asks for Jane's ticket. No password needed to ask.",
                engineer: "`DONT_REQ_PREAUTH` in `userAccountControl`.",
              },
            },
            {
              id: "atk-asrep",
              from: "kdc",
              to: "attacker",
              kind: "response",
              label: "AS-REP enc-part encrypted with Jane's key",
              title: "The answer is encrypted with Jane's password",
              explain: {
                new: "Part of the answer is locked with Jane's password-derived key, so the attacker can now guess passwords offline (`hashcat -m 18200`).",
                engineer: "Detect with event 4768 where pre-authentication type is 0.",
              },
            },
          ],
        },
      ],
      outcome: "Offline password cracking against a real user, starting from no credentials at all.",
      fix: "Never disable pre-authentication. Find affected accounts with `Get-ADUser -Filter 'DoesNotRequirePreAuth -eq $true'` and fix them; enforce long passwords.",
      refs: [{ label: "MITRE ATT&CK T1558.004 (AS-REP roasting)", url: "https://attack.mitre.org/techniques/T1558/004/" }],
    },
  ],
  refs: [
    { label: "RFC 4120 (Kerberos V5)", url: "https://www.rfc-editor.org/rfc/rfc4120" },
    { label: "Microsoft: Kerberos authentication overview", url: "https://learn.microsoft.com/windows-server/security/kerberos/kerberos-authentication-overview" },
  ],
};
