# SMTP + go-live runbook

Written 2026-12-10. Two parts: (A) the mail setup that must be done by hand in the Supabase
dashboard, (B) the scripted checks that prove the rest of the arcade is ready.

**Golden rule for this document:** no secret is ever written into this repo or into a chat message.
SMTP host/user/password go straight into the Supabase dashboard (or `create_secrets`, which writes
them to the project, not to a file).

---

## A. Custom SMTP (owner-approved, ~15 minutes)

### A1. Get SMTP credentials

Any of these work. Pick one the organisation already owns:

| Provider | Host | Port | Notes |
|---|---|---|---|
| Gmail / Google Workspace | `smtp.gmail.com` | 465 (SSL) | needs a 16-char **App Password**, 2FA on. Free tier caps ~500 recipients/day, and `From` must equal the account. |
| Resend | `smtp.resend.com` | 465 | user = `resend`, password = API key. Needs a verified sending domain for anything beyond the account owner's inbox. |
| Brevo | `smtp-relay.brevo.com` | 587 (STARTTLS) | user = login, password = SMTP key. |
| Mailgun | `smtp.mailgun.org` | 587 | user = postmaster@your-domain, password = SMTP password. |

For a one-day event the Gmail App Password route is the least setup; Resend is the least likely to
land in spam if a domain can be verified.

### A2. Enter it in the dashboard

Supabase dashboard → project `vnjkultjmauforpfhjrl` → **Authentication → Emails / SMTP settings**
(`/project/_/auth/smtp` — the connector does not expose SMTP, this step is dashboard-only):

- Enable custom SMTP.
- Host, port, username, password, sender name, sender email from A1.
- **Sender email must match the provider account/domain**, otherwise delivery is silently dropped.
- Save, then **Authentication → Rate Limits**: raise *Emails per hour* from 2 to at least 50 for the
  event day (and lower it back afterwards).

### A3. Re-check the two templates

**Authentication → Emails → Templates**

- *Confirm signup*: must contain `{{ .ConfirmationURL }}`.
- *Reset password*: must contain `{{ .ConfirmationURL }}`. The arcade sends a redirect back to
  `https://arcade.sankroong-emchai-github.workers.dev` (already in the allow-list).
- Optional but recommended for a Thai audience: translate the two templates' subject/body, keep the
  variables exactly as they are.

### A3b. STATE FOUND ON 2026-12-10 — one typo is breaking every email

`get_auth_config` shows custom SMTP is already switched on, but with a broken host:

| setting | live value | verdict |
|---|---|---|
| `smtp_host` | **`mtp.gmail.com`** | ❌ broken — the `s` is missing. DNS lookup fails (`Name or service not known`), so Supabase cannot open an SMTP connection and every confirmation / recovery mail errors out. |
| `smtp_port` | `465` | ✅ correct for implicit TLS |
| `smtp_user` / `smtp_admin_email` | `sankroong.emchai@gmail.com` | ✅ set |
| `smtp_sender_name` | `Christmas Arcade` | ✅ set |
| `smtp_max_frequency` | `60` | ✅ |
| `rate_limit_email_sent` | `50` | ✅ raised from 2 |
| `password_min_length` | `8` | ✅ now matches the frontend |
| `mailer_autoconfirm` | `false` | ✅ confirmation still required |

**Fix (dashboard only — the connector cannot write SMTP settings):** Authentication → SMTP settings →
change Host to `smtp.gmail.com` → Save → then do §A4 with a real third-party inbox.

Note: `get_auth_config` returns `smtp_pass` as a stored (encrypted/hashed) value, not the plain app
password. It was still exposed to the assistant session while diagnosing this, so rotating the Gmail
App Password after the event is the safe move: Google Account → Security → App passwords → revoke,
create a new one, paste it into the dashboard.

### A3c. After the host fix — still failing on 2026-12-10 (evidence + what to change)

Owner corrected the host to `smtp.gmail.com` (confirmed by `get_auth_config`), but auth still refuses
to send. Measured against the live project:

| probe | result |
|---|---|
| DNS `smtp.gmail.com` | resolves (173.194.43.108) |
| `POST /auth/v1/recover` (owner inbox) | `HTTP 500 · error_code unexpected_failure · "Error sending recovery email"`, failing in ~2 s |
| `POST /auth/v1/signup` (throwaway `@example.com`) | `HTTP 500 · "Error sending confirmation email"` |
| `POST /auth/v1/token?grant_type=password` (wrong password) | `HTTP 400 invalid_credentials` → the account itself is fine, only mail is broken |
| port 465 from an external host | connects but no SMTP banner in 4 s (implicit-TLS ports are blocked/timeout in many sandboxes) |
| port 587 from an external host | `220 smtp.gmail.com ESMTP …` immediately (STARTTLS reachable) |

A ~2 s failure is consistent with opening a TLS connection and being refused, not with a slow
network. Two settings are the usual culprits for Gmail:

1. **Port / TLS mode.** Supabase sends implicit TLS on **465**. If the project cannot reach 465,
   switch `smtp_port` to **587** in the dashboard (Gmail supports STARTTLS there) and save.
2. **The app password behind `smtp_user`.** If 587 still fails, rotate the Gmail App Password
   (Google Account → Security → App passwords → create new for “Mail”) and paste the 16 characters
   with **no spaces** into the dashboard. A revoked password produces exactly this generic 500.

If Gmail stays troublesome, move to a transactional provider (Resend/Brevo/Mailgun) and set SPF/DKIM
for the sending domain — better deliverability than a Gmail account for an event with many sign-ups.

Find the exact reason in **Supabase dashboard → Logs → Auth** and search for the `error_id` returned
by the failing request; the mail error is logged with the SMTP response.

### A3d. 2026-12-10, after switching to port 587 — still 500, credential unchanged

`get_auth_config` now reports `smtp_port = 587` (host `smtp.gmail.com`), and the live probes still fail:

| probe | result |
|---|---|
| `POST /auth/v1/recover` | `500 unexpected_failure` in 2.5 s |
| `POST /auth/v1/signup` | `500 "Error sending confirmation email"` in 2.7 s |

**The decisive detail:** the stored `smtp_pass` blob is byte-identical to the value read before the
change (`4962c1f0…f607`), so only the port was edited — the App Password was NOT replaced. A wrong or
revoked app password produces exactly this generic 500 on both 465 and 587.

**Do this next, in order:**

1. Google Account (sankroong.emchai@gmail.com) → Security → **2-Step Verification must be ON**.
2. Security → **App passwords** → delete the old one, create a new one for “Mail”.
3. Paste the 16 characters into Supabase → Authentication → SMTP settings → *Password* (**no spaces**),
   click Save. The stored blob must change — if it looks the same afterwards, the save did not take.
4. Re-run the two probes; both must return `200`.

If Gmail still refuses, move to a transactional provider (Resend/Brevo/Mailgun) whose SMTP password is
an API key — Gmail is the least reliable option for event-day volume anyway.

**Fallback while mail is broken (owner decision, not applied):** `mailer_autoconfirm = true` lets
people sign up and play immediately without the confirmation mail, but then (a) unverified addresses
can register and (b) password recovery stays broken, so a player who forgets a password is locked out
until staff reset it. Only consider this for a one-day event with staff on hand.

### A3e. RESOLVED 2026-12-10 — SMTP verified with a real inbox

After the App Password was rotated, both flows were proven end-to-end with a disposable third-party
inbox: signup → confirmation mail (~3 s) → verify → redirect to
`https://arcade.sankroong-emchai-github.workers.dev/#access_token=…` → password sign-in OK; and
`/auth/v1/recover` → “Reset your password” mail → link lands on the worker URL with a token. Probe
accounts were deleted afterwards.

Still worth doing once by hand from a phone, because a human will do it that way: sign up with a real
Gmail/Outlook address, open the mail on the phone, confirm, sign in, then use “ลืมรหัสผ่าน”.

### A4. Prove it works (do this, do not assume)

1. Sign up a **fresh, third-party inbox** (Gmail or Outlook, not the owner's address) on
   `https://arcade.sankroong-emchai-github.workers.dev`.
2. Confirm from the email, sign in with the new account — the confirmation link must land back on
   the Worker URL, not on localhost.
3. Click **ลืมรหัสผ่าน** with the same inbox, receive the reset mail, set a new password, sign in.
4. Check the new mail did not arrive in Spam/Promotions (if it did: add SPF/DKIM via the provider,
   or switch provider).

Record the time, inbox domain, and result in `docs/DEPLOYMENT_NOTES.md`.

### A5. Password policy (do it in the same dashboard visit)

**Authentication → Providers → Email → Password requirements**: set *Minimum password length* to
**8** (the frontend enforces 8; Auth was still 6). If the password-strength option is `low`, keep it
low — the frontend only checks length.

---

## B. Scripted pre-launch checks

```bash
cd /home/user/Arcade
node scripts/preflight.mjs                 # live DB + auth config + cron + content windows
node scripts/preflight.mjs --smtp-checked  # additionally asserts SMTP was configured
```

The script is read-only: it queries the project's REST/RPC surface with the publishable key and
prints PASS/FAIL per item. It never writes, never seeds, and never prints the anon key value.
Exit code 0 means every check passed.

What it checks:

1. Worker URL serves the app at `/` (HTTP 200, contains `Christmas Arcade`).
2. The eight launch games are enabled, have per-game ceilings and a rate limit, and have no stale
   `available_until` in the past.
3. `rewards` still expose the intended catalogue and every enabled reward has `stock` >= 0.
4. Auth config: `mailer_autoconfirm = false`, `password_min_length >= 8`, `site_url` = Worker URL,
   redirect allow-list contains the Worker URL. With `--smtp-checked`, also asserts the mail rate
   limit is > 2.
5. The three `pg_cron` jobs exist, are `active`, and ran without error at least once.
6. Snapshot sanity: exactly one `overall` set with `period_start is null`, `daily`/`weekly` sets are
   dated, ranks have no duplicates inside a set.
7. `arcade_events` is either empty **and** the UI block is hidden, or has at least one row with a
   future `ends_at`.
8. No `coin_transactions` row has an idempotency key duplicated, and the sum of deltas equals the
   wallet balance the app shows (sanity against double-minting).
