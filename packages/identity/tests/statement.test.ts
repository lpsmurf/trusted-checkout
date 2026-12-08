import { describe, it, expect } from "vitest";
import { buildStatement, statementsSatisfy, statementLabel } from "../src/index.js";

const policy = { minimumAge: 18, sanctionedNationalities: ["KP", "IR", "SY"], identityProviders: [0, 1] };

describe("eligibility statement", () => {
  const stmt = buildStatement(policy)[0].statement as any[];

  it("asks for age range on dob and nationality not in the sanctions set, revealing nothing", () => {
    expect(stmt.map((s) => s.type).sort()).toEqual(["AttributeInRange", "AttributeNotInSet"]);
    expect(stmt.find((s) => s.attributeTag === "nationality").set.sort()).toEqual(["IR", "KP", "SY"]);
    expect(stmt.some((s) => s.type === "RevealAttribute")).toBe(false);
  });

  it("accepts identical or stricter proofs and rejects looser ones", () => {
    expect(statementsSatisfy(stmt, stmt)).toBe(true);
    const stricter = stmt.map((s) => (s.attributeTag === "dob" ? { ...s, upper: "20000101" } : s));
    expect(statementsSatisfy(stricter, stmt)).toBe(true);
    const looser = stmt.map((s) => (s.attributeTag === "dob" ? { ...s, upper: "20201231" } : s));
    expect(statementsSatisfy(looser, stmt)).toBe(false);
    const fewerCountries = stmt.map((s) => (s.attributeTag === "nationality" ? { ...s, set: ["KP"] } : s));
    expect(statementsSatisfy(fewerCountries, stmt)).toBe(false);
  });

  it("labels the statement without attributes", () => {
    expect(statementLabel(policy)).toBe("age>=18;nationality-not-in:IR,KP,SY");
  });
});
