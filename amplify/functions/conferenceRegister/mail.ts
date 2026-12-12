/**
 * mail.ts
 * Sends plain-text emails, optionally with PDF attachments, through SES
 * (raw MIME, so attachments work). Every message is BCC'd to the event's
 * registration address for the office's records.
 */

import { SESv2Client, SendEmailCommand } from '@aws-sdk/client-sesv2';
import { randomUUID } from 'node:crypto';

const ses = new SESv2Client({});

export const SENDER = 'registration@opportunitycrudes.com';
const FROM = `Opportunity Crudes Conference <${SENDER}>`;

export type Attachment = { filename: string; content: Uint8Array; contentType?: string };

export type Mail = {
  to: string[];
  subject: string;
  text: string;
  replyTo?: string;
  bcc?: string[];
  attachments?: Attachment[];
};

// RFC 2047 encoded-word for headers with non-ASCII text.
const header = (v: string) =>
  /^[\x20-\x7e]*$/.test(v) ? v : `=?UTF-8?B?${Buffer.from(v, 'utf8').toString('base64')}?=`;

const base64Lines = (b: Buffer) => b.toString('base64').replace(/.{76}/g, '$&\r\n');

function mime(m: Mail): string {
  const boundary = `b_${randomUUID()}`;
  const lines: string[] = [
    `From: ${FROM}`,
    `To: ${m.to.join(', ')}`,
    ...(m.replyTo ? [`Reply-To: ${m.replyTo}`] : []),
    `Subject: ${header(m.subject)}`,
    'MIME-Version: 1.0',
    `Content-Type: multipart/mixed; boundary="${boundary}"`,
    '',
    `--${boundary}`,
    'Content-Type: text/plain; charset=UTF-8',
    'Content-Transfer-Encoding: base64',
    '',
    base64Lines(Buffer.from(m.text.replace(/\r?\n/g, '\r\n'), 'utf8')),
  ];
  for (const a of m.attachments ?? []) {
    lines.push(
      `--${boundary}`,
      `Content-Type: ${a.contentType ?? 'application/pdf'}; name="${a.filename}"`,
      `Content-Disposition: attachment; filename="${a.filename}"`,
      'Content-Transfer-Encoding: base64',
      '',
      base64Lines(Buffer.from(a.content)),
    );
  }
  lines.push(`--${boundary}--`, '');
  return lines.join('\r\n');
}

export async function sendMail(m: Mail): Promise<void> {
  const to = [...new Set(m.to.map(x => x.trim().toLowerCase()).filter(Boolean))];
  if (!to.length) return;
  const bcc = [...new Set((m.bcc ?? []).map(x => x.trim().toLowerCase()).filter(x => x && !to.includes(x)))];
  await ses.send(new SendEmailCommand({
    FromEmailAddress: FROM,
    // Bcc only in the envelope, never in the headers.
    Destination: { ToAddresses: to, BccAddresses: bcc.length ? bcc : undefined },
    Content: { Raw: { Data: Buffer.from(mime({ ...m, to })) } },
  }));
  console.log(`EMAIL_SENT to=${to.join(',')} subject="${m.subject}"`);
}
