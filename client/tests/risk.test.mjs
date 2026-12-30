import assert from "node:assert/strict";
import test from "node:test";
import { calculateRisk, hasOnlyAllianceKills } from "../src/lib/risk.ts";

function kill(id, alliance = 10) {
  return {
    killmail_id: id,
    victim: { alliance_id: alliance },
    attackers: [{ character_id: 1, alliance_id: alliance }],
  };
}

test("uses each kill's alliance and stops at 80 kills", () => {
  const kills = Array.from({ length: 79 }, (_, i) => kill(i + 1, i + 10));
  assert.equal(hasOnlyAllianceKills(1, 1, [kill(1)]), true);
  assert.equal(hasOnlyAllianceKills(1, 79, kills), true);
  assert.equal(hasOnlyAllianceKills(1, 80, [...kills, kill(80)]), false);
});

test("requires complete, distinct kills and a confirmed alliance match", () => {
  assert.equal(hasOnlyAllianceKills(1, 0, []), false);
  assert.equal(hasOnlyAllianceKills(1, 2, [kill(1)]), false);
  assert.equal(hasOnlyAllianceKills(1, 2, [kill(1), kill(1)]), false);
  assert.equal(hasOnlyAllianceKills(2, 1, [kill(1)]), false);
  const other = kill(2);
  other.victim.alliance_id = 20;
  assert.equal(hasOnlyAllianceKills(1, 2, [kill(1), other]), false);
  delete other.victim.alliance_id;
  delete other.attackers[0].alliance_id;
  assert.equal(hasOnlyAllianceKills(1, 1, [other]), false);
});

test("gang penalty rises linearly from 10% at 10 attackers to 70% at 40", () => {
  assert.equal(calculateRisk(80), 0.8);
  assert.equal(calculateRisk(80, 9.99), 0.8);
  for (const [size, expected] of [[10, 0.72], [25, 0.48], [40, 0.24], [100, 0.24]]) {
    assert.ok(Math.abs(calculateRisk(80, size) - expected) < 1e-12);
  }
});
