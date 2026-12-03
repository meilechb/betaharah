/** Merging two accounts (src/app/merge.ts): the merged document, and the one transaction that saves it. */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { mergeData, MergeRefused, parseMergeChoice, type MergeChoice } from '../src/app/merge';
import { newHousehold, type HouseholdData } from '../src/app/model';
import { REMINDER_KINDS } from '../src/app/settings';
import { createHousehold, getPhone, insertPhone, loadHousehold, mergeHouseholds, phoneHash } from '../src/app/store';
import { makeEnv, startDb, type TestDb } from './fakes';

const phone = (number: string) => ({ number, name: '', canUpdate: true, reminders: [...REMINDER_KINDS], verifiedAt: 1, consentAt: null, optedOut: false });
const flow = (id: string, abs: number) => ({ entry: { id, kind: 'flow' as const, onah: { abs, part: 'day' as const }, veset: true }, source: 'dashboard', note: null, createdAt: 1 });

function household(patch: Partial<HouseholdData>): HouseholdData {
  return { ...newHousehold(), ...patch };
}

const choice = (patch: Partial<MergeChoice> = {}): MergeChoice => ({ keep: 'this', settingsFrom: 'this', dropPhones: [], googleFrom: null, ...patch });

describe('the merged document', () => {
  it('withdraws access to the Google Calendar that is not kept', () => {
    const self = household({ phones: [phone('+17324440101')], google: { calendarId: 'a', refreshToken: 'token-a', connectedAt: 1 } });
    const other = household({ phones: [phone('+17324440102')], google: { calendarId: 'b', refreshToken: 'token-b', connectedAt: 1 } });
    const r = mergeData(self, other, choice({ keep: 'other', settingsFrom: 'other' }), '+17324440101');
    expect(r.data.google?.calendarId).toBe('b');
    expect(r.revokeTokens).toEqual(['token-a']);
    expect(r.data.sync.dirty).toBe(true);
  });

  it('asks which Google sign-in to keep when both accounts have one', () => {
    const self = household({ googleLogin: { email: 'a@example.com', name: 'A' } });
    const other = household({ googleLogin: { email: 'b@example.com', name: 'B' } });
    expect(() => mergeData(self, other, choice(), null)).toThrow(MergeRefused);
    const r = mergeData(self, other, choice({ googleFrom: 'other' }), null);
    expect(r.data.googleLogin?.email).toBe('b@example.com');
    expect(r.droppedGoogle).toBe('this');
  });

  it('combines dates without counting one twice, and adds up the texts sent this month', () => {
    const self = household({ phones: [phone('+17324440101')], entries: [flow('x', 100), flow('y', 130)], usage: { month: '2026-12', texts: 3 } });
    const other = household({ phones: [phone('+17324440102')], entries: [flow('z', 130), flow('y', 160)], usage: { month: '2026-12', texts: 4 } });
    const r = mergeData(self, other, choice({ keep: 'both' }), null);
    expect(r.data.entries.map(e => ('onah' in e.entry ? e.entry.onah.abs : 0))).toEqual([100, 130, 160]);
    expect(new Set(r.data.entries.map(e => e.entry.id)).size).toBe(3); // the repeated id was renamed
    expect(r.data.usage).toEqual({ month: '2026-12', texts: 7 });
  });

  it('refuses the test account', () => {
    expect(() => mergeData(household({ demo: true }), household({}), choice(), null)).toThrow(MergeRefused);
  });

  it('reads the choice strictly', () => {
    expect(() => parseMergeChoice({ keep: 'mine' })).toThrow();
    expect(() => parseMergeChoice({ keep: 'both' })).toThrow();
    expect(parseMergeChoice({ keep: 'other' })).toEqual({ keep: 'other', settingsFrom: 'other', dropPhones: [], googleFrom: null });
  });
});

describe('saving a merge', () => {
  let testDb: TestDb;
  beforeAll(async () => {
    testDb = await startDb();
  });
  afterAll(async () => {
    await testDb.dispose();
  });
  beforeEach(async () => {
    await testDb.reset();
  });

  it('changes nothing if either account was saved in the meantime', async () => {
    const env = makeEnv(testDb.db);
    const a = await createHousehold(env, household({ phones: [phone('+17324440101')] }), 1);
    const b = await createHousehold(env, household({ phones: [phone('+17324440102')] }), 1);
    await insertPhone(testDb.db, await phoneHash(env, '+17324440101'), a.id, null, 1);
    await insertPhone(testDb.db, await phoneHash(env, '+17324440102'), b.id, null, 1);
    const stale = { ...b, version: b.version - 1 };
    const merged = mergeData(a.data, b.data, choice(), '+17324440101').data;
    expect(await mergeHouseholds(env, { self: a, other: stale, data: merged, dropPhoneHashes: [], dropGoogleHashes: [], now: 2 })).toBe(false);
    expect(await loadHousehold(env, b.id)).not.toBeNull();
    expect((await loadHousehold(env, a.id))!.data.phones).toHaveLength(1);
    expect((await getPhone(testDb.db, await phoneHash(env, '+17324440102')))!.household_id).toBe(b.id);
    const { n } = (await testDb.db.prepare("SELECT COUNT(*) AS n FROM counters WHERE key LIKE 'merge-guard:%'").first<{ n: number }>())!;
    expect(n).toBe(0);
    // with the right versions it goes through
    expect(await mergeHouseholds(env, { self: a, other: b, data: merged, dropPhoneHashes: [], dropGoogleHashes: [], now: 2 })).toBe(true);
    expect(await loadHousehold(env, b.id)).toBeNull();
    expect((await loadHousehold(env, a.id))!.data.phones).toHaveLength(2);
    expect((await getPhone(testDb.db, await phoneHash(env, '+17324440102')))!.household_id).toBe(a.id);
  });
});
