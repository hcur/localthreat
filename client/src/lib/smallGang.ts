export type Killmail = {
  killmail_time: string;
  killmail_id: number;
  victim: {
    alliance_id?: number;
    ship_type_id: number;
  };
  attackers: Array<{
    character_id?: number;
    alliance_id?: number;
    ship_type_id?: number;
  }>;
};

export const recentDays = 30;

export function summarizeSmallGang(id: number, mails: Killmail[], now = Date.now()) {
  const cutoff = now - recentDays * 86_400_000;
  const seen = new Set<number>();
  const hulls = new Map<number, { id: number; count: number; last: number }>();
  let players = 0;
  let soloKills = 0;
  for (const mail of mails) {
    const time = Date.parse(mail.killmail_time);
    if (!(time >= cutoff && time <= now) || seen.has(mail.killmail_id)) continue;

    const pilot = mail.attackers.find(a => a.character_id === id);
    if (!pilot) continue;
    const size = new Set(mail.attackers.map(a => a.character_id).filter(Boolean)).size;
    if (size < 1 || size >= 10) continue;

    seen.add(mail.killmail_id);
    players += size;
    if (size === 1) soloKills++;

    // A missing ship still counts toward the pilot's average.
    const ship = pilot.ship_type_id;
    if (!ship) continue;
    const previous = hulls.get(ship);
    hulls.set(ship, {
      id: ship,
      count: (previous?.count ?? 0) + 1,
      last: Math.max(time, previous?.last ?? 0),
    });
  }

  if (!seen.size) return null;
  return {
    avgGangSize: players / seen.size,
    soloKills,
    gangKills: seen.size - soloKills,
    ships: [...hulls.values()]
      .sort((a, b) => b.count - a.count || b.last - a.last)
      .slice(0, 5),
  };
}
