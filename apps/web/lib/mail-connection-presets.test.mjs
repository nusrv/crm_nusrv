import test from 'node:test';
import assert from 'node:assert/strict';
import { SMARTERMAIL_IMAP, SMARTERMAIL_SMTP, SMTP_STARTTLS, M365_IMAP, M365_SMTP, mailConnectionPresetValues } from './mail-connection-presets.ts';

test('SmarterMail IMAP and SMTP presets use implicit TLS on 993 and 465', () => {
  assert.deepEqual(mailConnectionPresetValues('mail.example.test', SMARTERMAIL_IMAP), {
    host: 'mail.example.test', port: '993', secure: 'on',
  });
  assert.deepEqual(mailConnectionPresetValues('mail.example.test', SMARTERMAIL_SMTP), {
    host: 'mail.example.test', port: '465', secure: 'on',
  });
});

test('SmarterMail presets do not guess or replace the hostname', () => {
  for (const preset of [SMARTERMAIL_IMAP, SMARTERMAIL_SMTP, SMTP_STARTTLS]) {
    assert.equal(mailConnectionPresetValues('', preset).host, '');
    assert.equal(mailConnectionPresetValues('custom.example.test', preset).host, 'custom.example.test');
  }
});

test('explicit SMTP alternative uses port 587 and STARTTLS rather than implicit TLS', () => {
  assert.deepEqual(mailConnectionPresetValues('mail.example.test', SMTP_STARTTLS), {
    host: 'mail.example.test', port: '587', secure: 'off',
  });
});

test('explicit legacy Microsoft presets retain their established connection parameters', () => {
  assert.deepEqual(mailConnectionPresetValues('old.example.test', M365_IMAP), {
    host: 'outlook.office365.com', port: '993', secure: 'on',
  });
  assert.deepEqual(mailConnectionPresetValues('old.example.test', M365_SMTP), {
    host: 'smtp.office365.com', port: '587', secure: 'off',
  });
});
