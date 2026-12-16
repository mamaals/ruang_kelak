import { randomUUID } from 'node:crypto';
import { distinctAudience } from './notifications.service';
import { escapeHtml, notificationMessage } from './notification-template';

it('deduplicates normalized addresses and retains a registered recipient when available', () => {
  expect(distinctAudience([
    { id: null, email: ' Reader@Example.Test ' },
    { id: 'u1', email: 'reader@example.test' },
    { id: 'u2', email: 'reader@example.test' },
    { id: null, email: 'another@example.test' },
  ])).toEqual([{ id: 'u1', email: 'reader@example.test' }, { id: null, email: 'another@example.test' }]);
});

it('escapes HTML titles and names and constructs first-party URLs without accepting payload links', () => {
  const id = randomUUID();
  const capsuleId = randomUUID();
  const payload = { capsuleTitle: '<script>text</script>', inviterName: 'A & B', invitationToken: 'hidden',
    capsulePath: 'https://other.example.test/', workspacePath: '//other.example.test/' };
  const origin = 'https://ruangkelak.example.test';
  const common = { id, capsuleId, recipientEmail: 'reader@example.test', payload };
  const invite = notificationMessage({ ...common, eventType: 'INVITATION_SENT' }, origin);
  expect(invite.text).toContain(origin + '/workspace');
  expect(invite.html).toContain('A &amp; B');
  expect(invite.html).toContain('&lt;script&gt;text&lt;/script&gt;');
  expect(invite.html).not.toMatch(/<script>|other\.example|hidden/);
  const opening = notificationMessage({ ...common, eventType: 'CAPSULE_UNLOCKED' }, origin);
  expect(opening.html).toContain(origin + '/capsules/' + capsuleId);
  expect(opening.messageId).toBe('<' + id + '@ruangkelak.local>');
  expect(escapeHtml('"\'&<>')).toBe('&quot;&#39;&amp;&lt;&gt;');
});
