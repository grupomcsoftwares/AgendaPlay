export interface FamilyProfile {
  name: string;
  lastName: string;
  phone: string;
  isPrimary: boolean;
}

export function normalizeFamilyPhone(phone: string): string {
  return phone.replace(/\D/g, "");
}

export function normalizeFamilyName(name: string, lastName: string): string {
  return `${name} ${lastName}`
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .replace(/\s+/g, " ")
    .toLocaleLowerCase("pt-BR");
}

export function familyProfilesForPhone(
  profiles: FamilyProfile[],
  phone: string,
): FamilyProfile[] {
  const normalizedPhone = normalizeFamilyPhone(phone);
  if (!normalizedPhone) return [];

  return profiles
    .filter((profile) =>
      normalizeFamilyPhone(profile.phone) === normalizedPhone &&
      profile.name.trim() !== "" &&
      profile.lastName.trim() !== "",
    )
    .sort((a, b) => Number(b.isPrimary) - Number(a.isPrimary));
}

export function upsertFamilyProfile(
  profiles: FamilyProfile[],
  profile: FamilyProfile,
): FamilyProfile[] {
  const phone = normalizeFamilyPhone(profile.phone);
  const name = profile.name.trim();
  const lastName = profile.lastName.trim();
  if (!phone || !name || !lastName) return profiles;

  const targetKey = normalizeFamilyName(name, lastName);
  const matching = profiles.find((saved) =>
    normalizeFamilyPhone(saved.phone) === phone &&
    normalizeFamilyName(saved.name, saved.lastName) === targetKey,
  );
  const isPrimary = profile.isPrimary || matching?.isPrimary === true;
  const updated = profiles.map((saved) => {
    if (normalizeFamilyPhone(saved.phone) !== phone) return saved;
    const isSameProfile =
      normalizeFamilyName(saved.name, saved.lastName) === targetKey;
    return {
      ...saved,
      isPrimary: isPrimary ? isSameProfile : saved.isPrimary,
    };
  });

  if (matching) {
    return updated.map((saved) =>
      normalizeFamilyPhone(saved.phone) === phone &&
      normalizeFamilyName(saved.name, saved.lastName) === targetKey
        ? { ...saved, name, lastName, phone, isPrimary }
        : saved,
    );
  }

  return [...updated, { name, lastName, phone, isPrimary }];
}
