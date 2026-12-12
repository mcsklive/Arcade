/**
 * Christmas Office Arcade 2026 — Gmail relay for café order notifications.
 *
 * Why this exists: Resend's free tier will only deliver to the address that owns the Resend
 * account until a domain is verified. This Apps Script runs inside the owner's own Google
 * account, so it can mail anyone from that Gmail address — no domain, no card, ~100 mails/day.
 *
 * How to deploy (do this once):
 *   1. Open https://script.google.com  →  New project
 *   2. Delete the sample code, paste this whole file
 *   3. Change SECRET below to a long random string (keep it secret)
 *   4. Deploy → New deployment → type "Web app"
 *        Description : arcade café mail
 *        Execute as  : Me
 *        Who has access : Anyone
 *      → Deploy → copy the /exec URL
 *   5. Send the /exec URL + the SECRET to the Arcade side (they go into Edge Function secrets)
 *
 * The Arcade Edge Functions call this with:
 *   POST <exec url>  { "token": "<SECRET>", "to": ["a@b.c"], "subject": "...", "html": "..." }
 * and expect { "ok": true, "sent": 1 } back.
 */

// ---------------------------------------------------------------------------------------------
// Shared secret — already generated for this project. Change it only if you want to, and then
// tell the Arcade side so the ARCADE_MAIL_RELAY_TOKEN secret matches.
var SECRET = 'XxBoOJUwnKIcrnMW1x0KHZ15dZYVywtO'; // สุ่มให้แล้วสำหรับโปรเจกต์นี้ — ถ้าเปลี่ยน ต้องแจ้งฝั่ง Arcade ด้วย

// Shows in the recipient's inbox as the sender name (the address is your Gmail).
var SENDER_NAME = 'Christmas Arcade Café';

// Safety caps: a café queue will never legitimately exceed these in one message.
var MAX_RECIPIENTS = 5;
var DAILY_CAP = 90; // Gmail consumer quota is ~100/day including your own mail.

function jsonOut(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function isValidEmail(value) {
  return typeof value === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());
}

function sentToday() {
  var props = PropertiesService.getScriptProperties();
  var today = Utilities.formatDate(new Date(), 'Asia/Bangkok', 'yyyy-MM-dd');
  if (props.getProperty('counterDay') !== today) {
    props.setProperties({ counterDay: today, counterValue: '0' });
    return 0;
  }
  return Number(props.getProperty('counterValue') || '0');
}

function bumpCounter(by) {
  var props = PropertiesService.getScriptProperties();
  props.setProperty('counterValue', String(sentToday() + by));
}

/** Health check — open the /exec URL in a browser to confirm the deployment is live. */
function doGet() {
  return jsonOut({
    ok: true,
    ready: true,
    sender: Session.getEffectiveUser().getEmail(),
    sentToday: sentToday(),
    dailyCap: DAILY_CAP,
  });
}

function doPost(e) {
  try {
    var body = {};
    if (e && e.postData && e.postData.contents) body = JSON.parse(e.postData.contents);

    if (!body || body.token !== SECRET) {
      return jsonOut({ ok: false, error: 'unauthorized' });
    }

    var to = (body.to || []).filter(isValidEmail).slice(0, MAX_RECIPIENTS);
    if (!to.length) return jsonOut({ ok: false, error: 'no_recipient' });

    var subject = String(body.subject || 'Christmas Arcade').slice(0, 180);
    var html = String(body.html || '');
    if (!html) {
      return jsonOut({ ok: false, error: 'empty_body' });
    }

    if (sentToday() + to.length > DAILY_CAP) {
      return jsonOut({ ok: false, error: 'daily_cap', sentToday: sentToday() });
    }

    MailApp.sendEmail({
      to: to.join(','),
      subject: subject,
      htmlBody: html,
      name: SENDER_NAME,
    });
    bumpCounter(to.length);

    return jsonOut({ ok: true, sent: to.length });
  } catch (error) {
    return jsonOut({ ok: false, error: String(error) });
  }
}
