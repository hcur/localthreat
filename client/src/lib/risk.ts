export function gangPenaltyPercent(size?: number | null) {
  return typeof size === "number" && size >= 10
    ? Math.min(70, 10 + ((size - 10) / 30) * 60)
    : 0;
}

export function calculateRisk(dangerRatio?: number, avgGangSize?: number) {
  if (typeof dangerRatio !== "number") return null;

  const baseRisk = dangerRatio / 100;
  return baseRisk * ((100 - gangPenaltyPercent(avgGangSize)) / 100);
}

type AllianceKillmail = {
  killmail_id: number;
  victim: { alliance_id?: number };
  attackers: Array<{ character_id?: number; alliance_id?: number }>;
};

export function hasOnlyAllianceKills(
  characterId: number,
  killCount: number | undefined,
  killmails: AllianceKillmail[],
) {
  if (!killCount || killCount >= 80 || killmails.length !== killCount) {
    return false;
  }

  const seen = new Set<number>();
  return killmails.every(({ killmail_id, victim, attackers }) => {
    if (!Number.isInteger(killmail_id) || killmail_id <= 0 || seen.has(killmail_id)) {
      return false;
    }
    seen.add(killmail_id);
    const alliance = victim?.alliance_id;
    return (
      typeof alliance === "number" &&
      alliance > 0 &&
      attackers.find((a) => a.character_id === characterId)?.alliance_id === alliance
    );
  });
}
