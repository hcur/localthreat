import { summarizeSmallGang, type Killmail } from "~/lib/smallGang";
import { useCallback, useEffect, useMemo, useReducer, useRef } from "react";
import { calculateRisk, hasOnlyAllianceKills } from "~/lib/risk";

const delay = 100;

type State = {
  [Id in number]: {
    killCount: number | null;
    lossCount: number | null;
    dangerRatio: number | null;
    baseDanger: number | null;
    allianceOnly: boolean;
    gangRatio: number | null;
    avgGangSize: number | null;
    soloKills: number | null;
    gangKills: number | null;
    pointsPerKill: number | null;
    ships: Array<{ id: number; name: string }> | null;
    smallGang?: Awaited<ReturnType<typeof fetchCharacterShips>>["smallGang"];
    historyFailed?: boolean;
  };
};

type Data = {
  shipsDestroyed?: number;
  shipsLost?: number;
  dangerRatio?: number;
  gangRatio?: number;
  avgGangSize?: number;
  soloKills?: number;
  pointsDestroyed?: number;
  topLists?: Array<{
    type: string;
    values: Array<{ id: number; name: string }>;
  }>;
};

const shipNameCache = new Map<number, Promise<string>>();

function getShipName(id: number) {
  let request = shipNameCache.get(id);

  if (!request) {
    request = fetch(`https://esi.evetech.net/latest/universe/types/${id}/`)
      .then((response) => {
        if (!response.ok) {
          throw response;
        }
        return response.json();
      })
      .then((data: { name: string }) => data.name)
      .catch((error) => {
        console.error(error);
        return "Unknown ship";
      });
    shipNameCache.set(id, request);
  }

  return request;
}

async function fetchCharacterShips(characterId: number) {
  const response = await fetch(
    `https://zkillboard.com/api/kills/characterID/${characterId}/`,
  );

  if (!response.ok) {
    throw response;
  }

  const killmails = (await response.json()) as Killmail[];
  const allCounts = new Map<number, number>();
  const summary = summarizeSmallGang(characterId, killmails);

  for (const killmail of killmails) {
    const attacker = killmail.attackers.find(
      ({ character_id }) => character_id === characterId,
    );

    if (typeof attacker?.ship_type_id !== "number") {
      continue;
    }

    allCounts.set(
      attacker.ship_type_id,
      (allCounts.get(attacker.ship_type_id) ?? 0) + 1,
    );
  }

  const ships = await Promise.all(
    [...allCounts.entries()]
      .sort(([, left], [, right]) => right - left)
      .map(async ([id]) => ({ id, name: await getShipName(id) })),
  );
  const smallGang = summary && {
    ...summary,
    ships: await Promise.all(summary.ships.map(async ({ id, count, last }) => ({
      id,
      name: `${await getShipName(id)} · ${count} kill${count === 1 ? "" : "s"} · Last used ${new Date(last).toLocaleDateString()}`,
    }))),
  };
  return { ships, smallGang, killmails };
}

export function useZKillboard() {
  const { current: queue } = useRef(new Set<number>());
  const { current: pending } = useRef(new Set<number>());
  const [state, update] = useReducer(
    (state: State, patch: State) => ({
      ...state,
      ...patch,
    }),
    {},
  );

  useEffect(() => {
    const intervalId = setInterval(() => {
      const characterId = queue.values().next().value;

      if (!characterId) {
        return;
      }

      queue.delete(characterId);
      pending.add(characterId);

      fetch(`https://zkillboard.com/api/stats/characterID/${characterId}/kills/`)
        .then((response) => {
          if (!response.ok) {
            throw response;
          }
          return response.json();
        })
        .then((data: Data) => {
          const patch: State = {
            [characterId]: {
              killCount: data.shipsDestroyed ?? null,
              lossCount: data.shipsLost ?? null,
              baseDanger: data.dangerRatio ?? null,
              allianceOnly: false,
              dangerRatio: calculateRisk(data.dangerRatio, data.avgGangSize),
              gangRatio:
                typeof data.gangRatio === "number"
                  ? data.gangRatio / 100
                  : null,
              avgGangSize:
                typeof data.avgGangSize === "number"
                  ? data.avgGangSize
                  : null,
              soloKills:
                typeof data.soloKills === "number" ? data.soloKills : null,
              gangKills:
                typeof data.soloKills === "number" &&
                typeof data.shipsDestroyed === "number"
                  ? Math.max(0, data.shipsDestroyed - data.soloKills)
                  : null,
              pointsPerKill: calcPointsPerKill(
                data.pointsDestroyed,
                data.shipsDestroyed,
              ),
              ships:
                data.topLists
                  ?.find(({ type }) => type === "shipType")
                  ?.values.map(({ id, name }) => ({
                    id,
                    name,
                  })) ?? null,
            },
          };

          update(patch);

          fetchCharacterShips(characterId)
            .then(({ ships, smallGang, killmails }) => {
              const allianceOnly = hasOnlyAllianceKills(characterId, data.shipsDestroyed, killmails);
              update({
                [characterId]: {
                  ...patch[characterId],
                  allianceOnly,
                  dangerRatio: allianceOnly ? 0 : patch[characterId].dangerRatio,
                  ships: ships.length
                    ? ships
                    : patch[characterId].ships,
                  smallGang,
                },
              });
            })
            .catch((error) => {
              update({ [characterId]: { ...patch[characterId], historyFailed: true } });
              console.error(error);
            });
        })
        .catch((error) => {
          pending.delete(characterId);
          console.error(error);
        });
    }, delay);

    return () => {
      clearInterval(intervalId);
    };
  }, [queue, pending]);

  const query = useCallback(
    (id: number) => {
      if (id in state) {
        return state[id];
      }
      if (!pending.has(id)) queue.add(id);
    },
    [state, queue, pending],
  );

  return useMemo(() => ({ state, query }), [state, query]);
}

function calcPointsPerKill(
  points: number | undefined,
  ships: number | undefined,
): number | null {
  if (points === undefined || !ships) {
    return null;
  }
  return points / ships;
}
