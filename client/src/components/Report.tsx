import { recentDays } from "~/lib/smallGang";
import { gangPenaltyPercent } from "~/lib/risk";
import {
  useEffect,
  useMemo,
  useState,
  type HTMLAttributes,
  type MouseEvent,
  type ReactNode,
} from "react";
import { twMerge } from "tailwind-merge";
import { Entity } from "~/components/Entity";
import { Stat } from "~/components/Stat";
import { useAffiliations } from "~/lib/affiliations";
import { request } from "~/lib/api";
import { useAsync } from "~/lib/async";
import { usePaste } from "~/lib/clipboard";
import { useHistoryRecorder } from "~/lib/history";
import { useIds } from "~/lib/ids";
import { useNames } from "~/lib/names";
import type { Report } from "~/lib/report";
import {
  Ascending,
  compareEntityName,
  compareNumber,
  Descending,
  useSorting,
} from "~/lib/sorting";
import { useZKillboard } from "~/lib/zkillboard";

function Header({
  sorting,
  children,
  className,
  ...props
}: HTMLAttributes<HTMLTableCellElement> & {
  sorting?: [ReturnType<typeof useSorting<Row>>, keyof Row];
}) {
  const sortable = sorting !== undefined;
  const direction = sortable ? sorting[0].current[sorting[1]] : undefined;

  // onMouseDown is used to prevent the default text selection behavior.
  const onMouseDown = (event: MouseEvent) => {
    if (sortable) {
      event.preventDefault();
      sorting?.[0].set(sorting[1]);
    }
  };

  return (
    <th
      className={twMerge(
        "p-1.5 text-foreground/50",
        sortable ? "cursor-pointer" : "",
        className,
      )}
      onMouseDown={onMouseDown}
      {...props}
    >
      {children}

      {sortable ? (
        <span className="absolute ml-1">
          {direction === Ascending ? "↑" : direction === Descending ? "↓" : ""}
        </span>
      ) : null}
    </th>
  );
}

function Cell({
  className,
  children,
  ...props
}: HTMLAttributes<HTMLTableCellElement>) {
  return (
    <td
      className={twMerge(
        "p-1.5 first:rounded-l-lg last:rounded-r-lg",
        className,
      )}
      {...props}
    >
      {children}
    </td>
  );
}

function Summary({
  title,
  children,
}: {
  title: string;
  children: ReactNode[];
}) {
  return (
    <section className="grid grid-rows-[auto_1fr] self-stretch">
      <h1 className="p-1.5 text-foreground/50 font-bold">{title}</h1>

      <div className="rounded-lg bg-foreground/5 text-foreground/50 p-1.5">
        {children.length ? (
          <ul className="flex gap-1.5 flex-wrap">{children}</ul>
        ) : (
          <p className="py-1 text-center">Empty.</p>
        )}
      </div>
    </section>
  );
}

/**
 * Data structure for a row in the report table.
 *
 * - `undefined` means we haven't received that part of the data yet.
 * - `null` means we got it but the field is empty. e.g. The character has no faction.
 */
type Row = {
  character: { id?: number; name: string };
  corporation?: { id: number; name?: string };
  faction?: null | { id: number; name?: string };
  alliance?: null | { id: number; name?: string };
  ships?: null | { id: number; name: string }[];
  smallGang?: null | Pick<Row, "ships" | "avgGangSize" | "soloKills" | "gangKills">;
  historyFailed?: boolean;
  overallAverage?: number | null;
  dangerRatio?: number | null;
  baseDanger?: number | null;
  allianceOnly?: boolean;
  pointsPerKill?: number | null;
  gangRatio?: number | null;
  avgGangSize?: number | null;
  soloKills?: number | null;
  gangKills?: number | null;
  killCount?: number | null;
  lossCount?: number | null;
};

const comparers = {
  character: compareEntityName,
  corporation: compareEntityName,
  faction: compareEntityName,
  alliance: compareEntityName,
  dangerRatio: compareNumber,
  pointsPerKill: compareNumber,
  gangRatio: compareNumber,
  avgGangSize: compareNumber,
  killCount: compareNumber,
  lossCount: compareNumber,
};

function sorted<T>(array: T[], compare: (a: T, b: T) => number) {
  array.sort(compare);
  return array;
}

export function Report({ params }: { params: { reportId: string } }) {
  const { data, error, execute } = useAsync<Report>();
  const [smallGangOnly, setSmallGangOnly] = useState(false);

  useEffect(() => {
    execute(() => request("GET", `/v1/reports/${params.reportId}`));
  }, [params.reportId, execute]);

  usePaste((text) => {
    execute(() => request("PATCH", `/v1/reports/${params.reportId}`, text));
  });

  useHistoryRecorder(data);

  const sorting = useSorting<Row>(comparers, { dangerRatio: Descending });

  const ids = useIds();
  const names = useNames();
  const affiliations = useAffiliations();
  const zkillboard = useZKillboard();

  const rows = useMemo(
    () =>
      (data?.content ?? []).map((name) => {
        const characterId = ids.query("character", name);

        const corporationId = characterId
          ? affiliations.query("corporation", characterId)
          : undefined;

        const corporation = corporationId
          ? {
              id: corporationId,
              name: names.query("corporation", corporationId),
            }
          : undefined;

        const factionId = characterId
          ? affiliations.query("faction", characterId)
          : undefined;

        const faction = factionId
          ? {
              id: factionId,
              name: names.query("faction", factionId),
            }
          : factionId;

        const allianceId = characterId
          ? affiliations.query("alliance", characterId)
          : undefined;

        const alliance = allianceId
          ? {
              id: allianceId,
              name: names.query("alliance", allianceId),
            }
          : allianceId;

        const killboard =
          typeof characterId === "number"
            ? zkillboard.query(characterId)
            : {};

        return {
          character: {
            name,
            id: characterId,
          },
          corporation,
          faction,
          alliance,
          ...killboard,
        } as Row;
      }),
    [data?.content, ids, affiliations, names, zkillboard],
  );

  const table = useMemo(
    () => sorted(
      rows.flatMap((row) => {
        if (smallGangOnly && !row.smallGang) return [];
        return [{
          ...row,
          overallAverage: row.avgGangSize,
          ...(smallGangOnly ? row.smallGang : {}),
        }];
      }),
      sorting.sorter,
    ),
    [rows, smallGangOnly, sorting.sorter],
  );

  const { factions, corporations, alliances } = useMemo(() => {
    const factions = new Map<number, string | undefined>();
    const corporations = new Map<number, string | undefined>();
    const alliances = new Map<number, string | undefined>();

    for (const row of table) {
      if (row.faction?.id) {
        factions.set(row.faction.id, row.faction.name);
      }

      if (row.corporation?.id) {
        corporations.set(row.corporation.id, row.corporation.name);
      }

      if (row.alliance?.id) {
        alliances.set(row.alliance.id, row.alliance.name);
      }
    }

    return {
      factions: sorted(
        Array.from(factions.keys()).map((id) => ({
          id,
          name: factions.get(id),
        })),
        compareEntityName,
      ),
      corporations: sorted(
        Array.from(corporations.keys()).map((id) => ({
          id,
          name: corporations.get(id),
        })),
        compareEntityName,
      ),
      alliances: sorted(
        Array.from(alliances.keys()).map((id) => ({
          id,
          name: alliances.get(id),
        })),
        compareEntityName,
      ),
    };
  }, [table]);

  if (error) {
    return (
      <main className="self-center p-6">
        <article className="flex flex-col items-center gap-3 text-center">
          <h1 className="text-2xl font-bold opacity-50">Error</h1>
          <p className="w-1/2">
            An error occurred while processing your input. Please try again.
          </p>
        </article>
      </main>
    );
  }

  if (!data) {
    return (
      <main className="self-center p-6">
        <article className="flex flex-col items-center gap-3 text-center">
          <h1 className="text-2xl font-bold opacity-50">Loading…</h1>
          <p className="w-1/2">Fetching information, please wait.</p>
        </article>
      </main>
    );
  }

  return (
    <main className="p-6">
      <div className="relative grid items-start grid-cols-3 gap-6">
        <Summary title="Factions">
          {factions.map((faction) => (
            <li key={faction.id}>
              <Entity faction={faction} collapsed />
            </li>
          ))}
        </Summary>

        <Summary title="Corporations">
          {corporations.map((corporation) => (
            <li key={corporation.id}>
              <Entity corporation={corporation} collapsed />
            </li>
          ))}
        </Summary>

        <Summary title="Alliances">
          {alliances.map((alliance) => (
            <li key={alliance.id}>
              <Entity alliance={alliance} collapsed />
            </li>
          ))}
        </Summary>

        <div className="col-span-3 flex justify-end">
          <button
            type="button"
            role="switch"
            aria-checked={smallGangOnly}
            onClick={() => setSmallGangOnly((enabled) => !enabled)}
            className="flex items-center gap-2 rounded-full bg-foreground/5 px-3 py-1.5 text-sm text-foreground/70 transition-colors hover:bg-foreground/10"
          >
            <span
              className={`h-4 w-7 rounded-full p-0.5 transition-colors ${
                smallGangOnly ? "bg-accent" : "bg-foreground/20"
              }`}
            >
              <span
                className={`block h-3 w-3 rounded-full bg-background transition-transform ${
                  smallGangOnly ? "translate-x-3" : "translate-x-0"
                }`}
              />
            </span>
            Small gang (1–9 players, {recentDays} days)
          </button>
        </div>
        {smallGangOnly && (
          <p role="status" className="col-span-3 text-sm text-foreground/70">
            {table.length} of {rows.length} pilots match the latest available killmails.
            {" "}Ships and Avg. use qualifying kills only. Risk, P/K, K and L remain overall.
            {rows.some(row => row.smallGang === undefined && !row.historyFailed) && " Some pilots are still unverified."}
            {rows.some(row => row.historyFailed) && " Some kill histories were unavailable."}
          </p>
        )}

        <table className="w-full col-span-3 table-fixed">
          <thead className="sticky z-20 top-14">
            <tr>
              <Header
                sorting={[sorting, "character"]}
                className="text-left w-1/8"
              >
                Character ({table.length})
              </Header>
              <Header
                sorting={[sorting, "faction"]}
                className="text-left w-1/8"
              >
                Faction
              </Header>
              <Header
                sorting={[sorting, "corporation"]}
                className="text-left w-1/8"
              >
                Corporation
              </Header>
              <Header
                sorting={[sorting, "alliance"]}
                className="text-left w-1/8"
              >
                Alliance
              </Header>
              <Header className="text-left">{smallGangOnly ? "Top small-gang ships" : "Ships"}</Header>
              <Header
                title="Overall zKillboard risk reduced by 10% at 10 average attackers, rising to 70% at 40. Risk is 0% for 1–79 verified kills exclusively against alliance members."
                sorting={[sorting, "dangerRatio"]}
                className="w-24"
              >
                Risk
              </Header>
              <Header
                title={smallGangOnly ? "Average players on qualifying kills, including solo kills" : "Average attackers per killmail"}
                sorting={[sorting, "avgGangSize"]}
                className="w-24"
              >
                Avg.
              </Header>
              <Header
                title="Points per kill. Average of difficulty/value of their kills."
                sorting={[sorting, "pointsPerKill"]}
                className="w-24"
              >
                P/K
              </Header>
              <Header sorting={[sorting, "killCount"]} className="w-24">
                K
              </Header>
              <Header sorting={[sorting, "lossCount"]} className="w-24">
                L
              </Header>
            </tr>
          </thead>
          <tbody>
            {table.map((row, i) => (
              <tr
                key={row.character.name}
                className={i % 2 === 0 ? "bg-foreground/5" : ""}
              >
                <Cell>
                  <Entity character={row.character} />
                </Cell>
                <Cell>
                  <Entity faction={row.faction} />
                </Cell>
                <Cell>
                  <Entity corporation={row.corporation} />
                </Cell>
                <Cell>
                  <Entity alliance={row.alliance} />
                </Cell>
                <Cell>
                  <div className="overflow-x-scroll scrollbar-none">
                    <div className="flex gap-1.5">
                      {row.ships?.length
                        ? row.ships.map((ship) => (
                            <Entity
                              key={ship.id}
                              ship={ship}
                              showKills={smallGangOnly}
                              character={row.character}
                              className="min-w-max"
                              collapsed
                            />
                          ))
                        : row.ships === undefined
                          ? "⋯"
                          : "-"}
                    </div>
                  </div>
                </Cell>
                <Cell className="text-center">
                  <Stat
                    value={row.dangerRatio}
                    style="percent"
                    tooltip={
                      row.allianceOnly
                        ? "All verified kills were against alliance members"
                        : row.baseDanger != null && gangPenaltyPercent(row.overallAverage) > 0
                          ? `zKillboard risk: ${row.baseDanger}% reduced by ${Number(gangPenaltyPercent(row.overallAverage).toFixed(1))}% for ${row.overallAverage} overall average attackers`
                          : undefined
                    }
                  />
                </Cell>
                <Cell className="text-center">
                  <Stat
                    value={row.avgGangSize}
                    tooltip={
                      row.soloKills !== undefined &&
                      row.gangKills !== undefined
                        ? `Solo: ${row.soloKills ?? "—"} kills · Group: ${row.gangKills ?? "—"} kills`
                        : "Group / solo kill breakdown unavailable"
                    }
                  />
                </Cell>
                <Cell className="text-center">
                  <Stat value={row.pointsPerKill} />
                </Cell>
                <Cell className="text-center">
                  <Stat value={row.killCount} />
                </Cell>
                <Cell className="text-center">
                  <Stat value={row.lossCount} />
                </Cell>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </main>
  );
}
