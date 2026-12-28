import { useCallback, useEffect, useMemo, useReducer } from "react";

const queue = new Set<number>();
const delay = 100;

type State = {
  [Id in number]: {
    killCount: number | null;
    lossCount: number | null;
    dangerRatio: number | null;
    gangRatio: number | null;
    avgGangSize: number | null;
    soloKills: number | null;
    gangKills: number | null;
    pointsPerKill: number | null;
    ships: Array<{ id: number; name: string }> | null;
    smallGangShips: Array<{ id: number; name: string }> | null;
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

type Killmail = {
  victim: {
    ship_type_id: number;
  };
  attackers: Array<{
    character_id?: number;
    ship_type_id?: number;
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
  const smallGangCounts = new Map<number, number>();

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

    if (killmail.attackers.length <= 10) {
      smallGangCounts.set(
        attacker.ship_type_id,
        (smallGangCounts.get(attacker.ship_type_id) ?? 0) + 1,
      );
    }
  }

  const resolveShips = (counts: Map<number, number>) =>
    Promise.all(
      Array.from(counts.entries())
      .sort(([, left], [, right]) => right - left)
      .map(async ([id]) => ({
        id,
        name: await getShipName(id),
      })),
    );

  const [ships, smallGangShips] = await Promise.all([
    resolveShips(allCounts),
    resolveShips(smallGangCounts),
  ]);

  return { ships, smallGangShips };
}

export function useZKillboard() {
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
              dangerRatio:
                typeof data.dangerRatio === "number"
                  ? data.dangerRatio / 100
                  : null,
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
              smallGangShips: null,
            },
          };

          update(patch);

          fetchCharacterShips(characterId)
            .then(({ ships, smallGangShips }) => {
              update({
                [characterId]: {
                  ...patch[characterId],
                  ships: ships.length
                    ? ships
                    : patch[characterId].ships,
                  smallGangShips,
                },
              });
            })
            .catch((error) => {
              console.error(error);
            });
        })
        .catch((error) => {
          console.error(error);
        });
    }, delay);

    return () => {
      clearInterval(intervalId);
    };
  }, []);

  const query = useCallback(
    (id: number) => {
      if (id in state) {
        return state[id];
      }
      queue.add(id);
    },
    [state],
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
