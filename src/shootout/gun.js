// The weapons are in weapons.json. `scope` is the size of the scope as a share of the
// screen, `zooms` how much it can enlarge. A weapon fires `magazine` shots, `intervalMs`
// apart, and then takes `reloadMs`. `isAutomatic`: goes on as long as the button is held.
// `catchesAll`: hits every face in the scope, not just the one closest to the middle.
// `emptySince`: starts empty, for a weapon that was changed during the round.
export const createGun = ({ magazine, intervalMs, reloadMs }, emptySince = null) => {
  let rounds = emptySince === null ? magazine : 0;
  let readyAt = emptySince === null ? 0 : emptySince + reloadMs;
  return {
    // Whether a shot leaves the gun
    shoot: (now) => {
      if (now < readyAt) return false;
      if (rounds === 0) rounds = magazine;
      rounds -= 1;
      readyAt = now + (rounds === 0 ? reloadMs : intervalMs);
      return true;
    },
    // What there is to see: { rounds, reloadsIn } (0 when it is not reloading)
    status: (now) => {
      const isReloading = rounds === 0 && now < readyAt;
      return { rounds: rounds === 0 && !isReloading ? magazine : rounds, reloadsIn: isReloading ? readyAt - now : 0 };
    },
  };
};
