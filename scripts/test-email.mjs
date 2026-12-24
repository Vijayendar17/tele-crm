// Checks the SMTP login and sends one test message.
// Usage: npm run test-email -- you@example.com   (defaults to SMTP_USER)
import nodemailer from 'nodemailer';

const { SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, SMTP_FROM } = process.env;
const missing = ['SMTP_HOST', 'SMTP_USER', 'SMTP_PASS', 'SMTP_FROM'].filter((k) => !process.env[k]);
if (missing.length) {
  console.error(`Missing in .env.local: ${missing.join(', ')}`);
  process.exit(1);
}

const port = Number(SMTP_PORT || 587);
const transporter = nodemailer.createTransport({
  host: SMTP_HOST,
  port,
  secure: port === 465,
  auth: { user: SMTP_USER, pass: SMTP_PASS },
});
const to = process.argv[2] || SMTP_USER;

try {
  await transporter.verify();
  await transporter.sendMail({ from: SMTP_FROM, to, subject: 'CRM SMTP test', text: 'SMTP is working.' });
  console.log(`Test email sent to ${to}`);
} catch (err) {
  console.error(`SMTP failed: ${err.message}`);
  process.exit(1);
}
