import assert from "node:assert/strict";
import test from "node:test";
import { summarizeSmallGang } from "../src/lib/smallGang.ts";

const now = Date.UTC(2026, 11, 29);
function mail(id, size, days, ship) {
  return {
    killmail_id: id,
    killmail_time: new Date(now - days * 86400000).toISOString(),
    attackers: [
      ...Array.from({ length: size }, (_, i) => ({
        character_id: i + 1, ship_type_id: i ? 999 : ship,
      })),
      { ship_type_id: 888 },
    ],
  };
}

test("only recent kills with the pilot and fewer than ten players qualify", () => {
  const excluded = [mail(1, 10, 1), mail(2, 3, 31), mail(3, 1, -1),
    { ...mail(4, 1, 0), killmail_time: "invalid" }];
  assert.equal(summarizeSmallGang(1, excluded, now), null);
  assert.equal(summarizeSmallGang(3, [mail(5, 2, 0)], now), null);
  const solo = mail(6, 1, 30);
  const group = mail(7, 9, 0);
  group.attackers.push(group.attackers[0]);
  assert.deepEqual(summarizeSmallGang(1, [...excluded, solo, solo, group], now),
    { avgGangSize: 5, soloKills: 1, gangKills: 1, ships: [] });
});

test("rank the pilot's five most used qualifying hulls, breaking ties by recency", () => {
  const mails = [mail(1, 2, 20, 10), mail(2, 1, 21, 10), mail(3, 10, 0, 99),
    mail(4, 2, 31, 99), ...[1, 2, 3, 4, 5].map(i => mail(i+4, 3, i, i))];
  const result = summarizeSmallGang(1, mails.reverse(), now);
  assert.deepEqual(result.ships.map(s => s.id), [10, 1, 2, 3, 4]);
  assert.equal(result.ships[0].count, 2);
  assert.equal(result.ships[0].last, now - 20 * 86400000);
});
