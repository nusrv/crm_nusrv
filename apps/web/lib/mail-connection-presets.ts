export type MailConnectionPreset = Readonly<{ host?: string; port: number; secure: boolean }>;

// A mailbox provider's hostname is installation-specific; only legacy Microsoft
// cloud presets carry a fixed host. SmarterMail presets never replace a typed host.
export const SMARTERMAIL_IMAP = { port: 993, secure: true } as const;
export const SMARTERMAIL_SMTP = { port: 465, secure: true } as const;
export const SMTP_STARTTLS = { port: 587, secure: false } as const;
export const M365_IMAP = { host: 'outlook.office365.com', port: 993, secure: true } as const;
export const M365_SMTP = { host: 'smtp.office365.com', port: 587, secure: false } as const;

export function mailConnectionPresetValues(currentHost: string, preset: MailConnectionPreset) {
  return {
    host: preset.host ?? currentHost,
    port: String(preset.port),
    secure: preset.secure ? 'on' : 'off',
  } as const;
}
