import {
  ageInYears,
  birthDateProblem,
  isValidCollarCode,
  normalizeCollarCode,
  parseCalendarDate,
  searchKey,
} from './pet-rules';

describe('règles du chien', () => {
  const now = new Date('2026-11-13T10:00:00Z');

  it('date calendaire : format et existence', () => {
    expect(parseCalendarDate('2023-04-12')?.toISOString()).toBe('2023-04-12T00:00:00.000Z');
    expect(parseCalendarDate('2023-02-30')).toBeNull();
    expect(parseCalendarDate('12/04/2023')).toBeNull();
  });

  it("date de naissance : invalide, dans le futur, ou acceptée (aujourd'hui compris, tous fuseaux)", () => {
    expect(birthDateProblem('2023-13-01', now)).toBe('INVALID_DATE');
    expect(birthDateProblem(20230412, now)).toBe('INVALID_DATE');
    expect(birthDateProblem('2026-11-16', now)).toBe('BIRTH_DATE_IN_FUTURE');
    expect(birthDateProblem('2026-11-14', new Date('2026-11-13T23:00:00Z'))).toBeNull();
    expect(birthDateProblem('2026-11-13', now)).toBeNull();
  });

  it('âge en années à 0,1 près', () => {
    expect(ageInYears(new Date('2023-04-12'), now)).toBe(3.6);
    expect(ageInYears(new Date('2027-01-01'), now)).toBe(0);
  });

  it('code collier : normalisé puis vérifié (PW- + 6 caractères)', () => {
    expect(normalizeCollarCode(' pw-c28a 4f ')).toBe('PW-C28A4F');
    expect(isValidCollarCode('PW-C28A4F')).toBe(true);
    expect(isValidCollarCode('PW-C28A4')).toBe(false);
    expect(isValidCollarCode('XX-C28A4F')).toBe(false);
    expect(isValidCollarCode('PW-C28A4F9')).toBe(false);
  });

  it('recherche sans casse ni accents', () => {
    expect(searchKey('  Husky SIBÉRIEN ')).toBe('husky siberien');
    expect(searchKey('Bouledogue Français').includes(searchKey('francais'))).toBe(true);
  });
});
