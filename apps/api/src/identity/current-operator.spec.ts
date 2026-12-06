import { jest } from '@jest/globals';
import { ForbiddenException } from '@nestjs/common';
import { requireCurrentOperator } from './current-operator';

describe('historical actor boundary', () => {
  it('locks and returns a current ADMIN identity', async () => {
    const query = jest.fn(() => Promise.resolve([{ id: 'admin', displayName: 'Operator' }]));
    await expect(requireCurrentOperator({ $queryRaw: query } as never, 'admin')).resolves.toEqual({ id: 'admin', displayName: 'Operator' });
    expect(query).toHaveBeenCalledWith(expect.arrayContaining([expect.stringContaining('FOR UPDATE')]), 'admin');
  });
  it('does not authorize a deleted or mismatched identity', async () => {
    for (const rows of [[], [{ id: 'other', displayName: 'Other' }]]) {
      const query = jest.fn(() => Promise.resolve(rows));
      await expect(requireCurrentOperator({ $queryRaw: query } as never, 'admin')).rejects.toBeInstanceOf(ForbiddenException);
    }
  });
});
