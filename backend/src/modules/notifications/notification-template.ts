import { isUUID } from 'class-validator';
import type { Notification } from '@prisma/client';
import { type MailMessage, notificationSubjects } from './mail-transport';

export function escapeHtml(value: string) {
  const entities: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  return value.replace(/[&<>"']/g, character => entities[character]);
}

export function notificationMessage(row: Pick<Notification, 'id' | 'capsuleId' | 'eventType' | 'recipientEmail' | 'payload'>,
  appOrigin: string): MailMessage {
  const payload = row.payload && typeof row.payload === 'object' && !Array.isArray(row.payload) ? row.payload : {};
  const title = typeof payload.capsuleTitle === 'string' ? payload.capsuleTitle : 'Untitled capsule';
  const inviter = typeof payload.inviterName === 'string' ? payload.inviterName : 'A capsule owner';
  const invitation = row.eventType === 'INVITATION_SENT';
  const opening = row.eventType === 'CAPSULE_UNLOCKED';
  const url = new URL(!invitation && row.capsuleId && isUUID(row.capsuleId)
    ? '/capsules/' + encodeURIComponent(row.capsuleId) : '/workspace', appOrigin).href;
  const line = invitation ? inviter + ' invited you to join “' + title + '”.'
    : opening ? '“' + title + '” is ready to open.' : '“' + title + '” has been sealed.';
  const link = invitation ? 'See your invitations' : opening ? 'Open capsule' : 'View capsule';
  return {
    to: row.recipientEmail, subject: notificationSubjects[row.eventType], messageId: '<' + row.id + '@ruangkelak.local>',
    text: line + '\n\n' + link + ': ' + url,
    html: '<p>' + escapeHtml(line) + '</p><p><a href="' + escapeHtml(url) + '">' + link + '</a></p>',
  };
}
