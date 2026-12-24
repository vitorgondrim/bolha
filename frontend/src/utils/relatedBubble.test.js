import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { selectRelatedBubble } from "./relatedBubble.js";

const now = 1000;
const make = (id, subject, author, extra = {}) => ({
  _id: id, subject, author, expiresAt: new Date(5000).toISOString(), ...extra,
});
const current = make("a", "Humor", "one");

describe("exploração de outras bolhas", () => {
  it("aceita duas bolhas de Humor, inclusive quando agrupadas", () => {
    const child = make("b", "Humor", "one");
    assert.equal(selectRelatedBubble([{ ...current, children: [child] }], current, [], now)._id, "b");
    assert.equal(selectRelatedBubble([current, child], child, [], now)._id, "a");
  });
  it("prefere outro autor ainda não visitado, independentemente do assunto", () => {
    const items = [make("b", "Humor", "two"), make("c", "Esporte", "one"),
      make("d", "Cinema", "two"), make("e", "Ciência", "three")];
    assert.equal(selectRelatedBubble(items, current, ["d"], now)._id, "b");
    assert.equal(selectRelatedBubble(items, current, ["b", "d"], now)._id, "e");
  });
  it("ignora a própria bolha, expiradas, ocultas e privadas", () => {
    const items = [current, make("b", "Esporte", "one"), make("c", "Cinema", "two", { diedAt: "x" }),
      make("d", "Ciência", "two", { expiresAt: new Date(0).toISOString() }),
      make("e", "Arte", "two", { isHiddenByModeration: true }),
      make("f", "Humor", "two", { isPrivate: true })];
    assert.equal(selectRelatedBubble(items, current, [], now)._id, "b");
    assert.equal(selectRelatedBubble([current], current, [], now), null);
    assert.equal(selectRelatedBubble([current, ...items.slice(2)], current, [], now), null);
  });
});
