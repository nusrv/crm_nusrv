import { customerPackageDetails, customerServiceIdentifiers } from './reminder-package-details';

describe('customer-facing subscription details', () => {
  it('uses approved historical specification keys without disclosing unknown/internal values', () => {
    expect(customerPackageDetails({ webSpaceGb: 50, emailAccounts: 'Unlimited', supplierCost: 500, password: 'secret', operatingSystem: 'Linux' })).toEqual(['Web space: 50 GB', 'Email accounts: Unlimited', 'Operating system: Linux']);
    expect(customerPackageDetails(null)).toEqual([]);
    expect(customerPackageDetails({ webSpaceGb: 'invalid', emailAccounts: -1 })).toEqual([]);
  });
  it('renders domain identifiers without internal server account values', () => {
    expect(customerServiceIdentifiers([{ type: 'DOMAIN', value: 'example.test' }, { type: 'SERVER_ACCOUNT', value: 'private' }])).toEqual(['Domain: example.test']);
  });
});
