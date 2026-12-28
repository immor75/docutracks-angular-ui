import { describe, expect, it } from 'vitest';
import { License, licensingCall, needsAda } from './licensing-api';

const licence: License = { Id: 5, CaseId: 50, Type: 1, LicenseNumber: 'ΑΔ-1' };
const exemption: License = { Id: 6, CaseId: 60, Type: 2 };

describe('licensing calls', () => {
  it('licences and exemptions differ in path and id', () => {
    expect(licensingCall('Assign', licence, { comment: 'x', users: [3] })).toEqual({ path: 'License/Assign', body: { IdLicense: 5, Asignees: [3], Comment: 'x' } });
    expect(licensingCall('Assign', exemption, { comment: '', users: [3] })).toEqual({ path: 'Exclusion/Assign', body: { IdExclusion: 6, Asignees: [3], Comment: '' } });
    expect(licensingCall('NewVersion', exemption, { comment: '', documentId: 9 })).toEqual({ path: 'Exclusion/NewVersion', body: { IdLicense: 6, IdDocument: 9, Comment: '' } });
  });
  it('the document goes under the name each service expects', () => {
    expect(licensingCall('Partition', licence, { comment: '', documentId: 9, partitions: 2 }).body).toMatchObject({ DocumentId: 9, Partitions: 2 });
    expect(licensingCall('Revoke', licence, { comment: '', documentId: 9, revocation: 'licensePaused' })).toEqual({
      path: 'LicenseRevocted', body: { IdLicense: 5, IdDocument: 9, Action: 'licensePaused', Comment: '' },
    });
  });
  it('ΑΔΑ is not needed for a pause, nor to activate a paused case', () => {
    expect(needsAda('Union', licence, 'x')).toBe(true);
    expect(needsAda('Revoke', licence, 'x', 'licenseRevocted')).toBe(true);
    expect(needsAda('Revoke', licence, 'x', 'licensePaused')).toBe(false);
    expect(needsAda('Activate', licence, 'licensePaused')).toBe(false);
    expect(needsAda('Activate', licence, 'licenseInactive')).toBe(true);
    expect(needsAda('Activate', exemption, 'licenseInactive')).toBe(false);
  });
});
