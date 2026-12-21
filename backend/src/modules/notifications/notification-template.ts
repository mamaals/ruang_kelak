import { isUUID } from 'class-validator';
import type { Notification } from '@prisma/client';
import { type MailMessage, notificationSubjects } from './mail-transport';

export function escapeHtml(value: string) {
  const entities: Record<string, string> = {
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  };
  return value.replace(/[&<>"']/g, character => entities[character]);
}

function renderEmail(heading: string, line: string, link: string, url: string) {
  const safeUrl = escapeHtml(url);
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Ruang Kelak</title>
</head>
<body style="margin:0;padding:0;background-color:#F7F0E6;color:#483329;font-family:Arial,Helvetica,sans-serif;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#F7F0E6;">
    <tr>
      <td align="center" style="padding:32px 16px;">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;">
          <tr>
            <td align="center" style="padding:0 0 24px;font-family:Georgia,'Times New Roman',serif;font-size:29px;font-weight:bold;letter-spacing:-1px;color:#351D12;">
              Ruang Kelak
            </td>
          </tr>
          <tr>
            <td bgcolor="#FFFAF3" style="background-color:#FFFAF3;border:1px solid #C7B4A0;border-radius:12px;padding:36px 28px;">
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0">
                <tr>
                  <td align="center" style="padding:0 0 24px;">
                    <table role="presentation" width="48" cellspacing="0" cellpadding="0">
                      <tr><td height="3" bgcolor="#E1CBB2" style="height:3px;font-size:0;line-height:0;background-color:#E1CBB2;">&nbsp;</td></tr>
                    </table>
                  </td>
                </tr>
                <tr>
                  <td align="center" style="padding:0 0 16px;">
                    <h1 style="margin:0;color:#352718;font-family:Georgia,'Times New Roman',serif;font-size:34px;line-height:1.14;font-weight:bold;letter-spacing:-1px;">
                      ${escapeHtml(heading)}
                    </h1>
                  </td>
                </tr>
                <tr>
                  <td align="center" style="padding:0 0 28px;">
                    <p style="margin:0;font-size:16px;line-height:1.65;color:#483329;overflow-wrap:anywhere;word-break:break-word;">
                      ${escapeHtml(line)}
                    </p>
                  </td>
                </tr>
                <tr>
                  <td align="center">
                    <table role="presentation" cellspacing="0" cellpadding="0">
                      <tr>
                        <td bgcolor="#351D12" align="center" style="background-color:#351D12;border-radius:7px;">
                          <a href="${safeUrl}" style="display:inline-block;padding:15px 25px;color:#FFFAF3;font-size:15px;font-weight:bold;line-height:1.4;text-decoration:none;border:1px solid #351D12;border-radius:7px;">
                            ${escapeHtml(link)}
                          </a>
                        </td>
                      </tr>
                    </table>
                  </td>
                </tr>
                <tr>
                  <td align="center" style="padding:28px 0 0;">
                    <p style="margin:0;padding-top:20px;border-top:1px solid #E7DACB;font-size:12px;line-height:1.6;color:#896247;">
                      If the button doesn't work, <a href="${safeUrl}" style="color:#483329;text-decoration:underline;">open Ruang Kelak here</a>.
                    </p>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td align="center" style="padding:22px 10px 0;color:#896247;font-size:13px;line-height:1.5;font-family:Georgia,'Times New Roman',serif;font-style:italic;">
              Keep what matters, for later.
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

export function notificationMessage(
  row: Pick<Notification, 'id' | 'capsuleId' | 'eventType' | 'recipientEmail' | 'payload'>,
  appOrigin: string,
): MailMessage {
  const payload = row.payload && typeof row.payload === 'object' && !Array.isArray(row.payload)
    ? row.payload : {};
  const title = typeof payload.capsuleTitle === 'string' ? payload.capsuleTitle : 'Untitled capsule';
  const inviter = typeof payload.inviterName === 'string' ? payload.inviterName : 'A capsule owner';
  const invitation = row.eventType === 'INVITATION_SENT';
  const opening = row.eventType === 'CAPSULE_UNLOCKED';

  const url = new URL(!invitation && row.capsuleId && isUUID(row.capsuleId)
    ? '/capsules/' + encodeURIComponent(row.capsuleId) : '/workspace', appOrigin).href;

  const heading = invitation ? 'Some memories are better shared.'
    : opening ? 'It’s time to remember.'
      : 'Safely kept for another day.';

  const line = invitation ? inviter + ' invited you to join “' + title + '”.'
    : opening ? '“' + title + '” is ready to open.' : '“' + title + '” has been sealed.';

  // Invitation acceptance still happens inside the workspace.
  const link = invitation ? 'See your invitations' : opening ? 'Open capsule' : 'View capsule';

  return {
    to: row.recipientEmail,
    subject: notificationSubjects[row.eventType],
    messageId: '<' + row.id + '@ruangkelak.local>',
    text: line + '\n\n' + link + ': ' + url,
    html: renderEmail(heading, line, link, url),
  };
}
