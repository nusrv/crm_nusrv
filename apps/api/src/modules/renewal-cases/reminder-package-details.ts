const numeric: ReadonlyArray<[string, string, string]> = [
  ['webSpaceGb', 'Web space', 'GB'], ['mailSpaceGb', 'Mail space', 'GB'],
  ['monthlyTransferGb', 'Monthly transfer', 'GB'], ['domainRegistrations', 'Domain registrations', ''],
  ['warrantyUsd', 'Certificate warranty', 'USD'], ['ramGb', 'RAM', 'GB'], ['cpuCores', 'CPU cores', ''],
  ['storageSsdGb', 'SSD storage', 'GB'], ['tickets', 'Support tickets', ''],
  ['responseHoursLessThan', 'Response time less than', 'hours'], ['expiresAfterMonths', 'Support validity', 'months'],
];

/** Use historical subscription specifications, not the current catalog or arbitrary internal JSON. */
export function customerPackageDetails(snapshot: unknown): string[] {
  if (!snapshot || typeof snapshot !== 'object' || Array.isArray(snapshot)) return [];
  const data = snapshot as Record<string, unknown>;
  const lines: string[] = [];
  for (const [key, label, unit] of numeric) {
    const value = data[key];
    if (typeof value === 'number' && Number.isFinite(value) && value >= 0) lines.push(label + ': ' + value + (unit ? ' ' + unit : ''));
  }
  if (data.emailAccounts === 'Unlimited') lines.push('Email accounts: Unlimited');
  else if (typeof data.emailAccounts === 'number' && Number.isSafeInteger(data.emailAccounts) && data.emailAccounts >= 0) lines.push('Email accounts: ' + data.emailAccounts);
  if (data.operatingSystem === 'Linux' || data.operatingSystem === 'Windows') lines.push('Operating system: ' + data.operatingSystem);
  if (data.validation === 'single-domain' || data.validation === 'domain-and-subdomain') lines.push('Certificate coverage: ' + data.validation);
  if (data.firewall === true) lines.push('Firewall included');
  if (data.includesInstallationTool === true) lines.push('Installation tool included');
  if (data.vip === true) lines.push('VIP support included');
  if (data.includes === 'SSL Certificate') lines.push('SSL certificate included');
  return lines;
}

export function customerServiceIdentifiers(identifiers: ReadonlyArray<{ type: string; value: string }>): string[] {
  return identifiers.filter(item => item.type === 'DOMAIN' || item.type === 'MAIL_DOMAIN')
    .map(item => (item.type === 'DOMAIN' ? 'Domain: ' : 'Mail domain: ') + item.value.replace(/[\r\n]/g, ' ').trim())
    .filter(line => !line.endsWith(': '));
}
