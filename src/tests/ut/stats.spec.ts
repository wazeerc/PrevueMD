import { countCharacters, countWords } from "@/utils/stats";
import { describe, expect, it } from "vitest";

describe("stats utils", () => {
  describe("countWords", () => {
    it("counts words separated by Unicode whitespace", () => {
      expect(countWords("Hello\u00a0world\nagain")).toBe(3);
      expect(countWords("Hello\u3000world")).toBe(2);
    });

    it("returns zero for empty or whitespace-only text", () => {
      expect(countWords("")).toBe(0);
      expect(countWords("   \n\t")).toBe(0);
    });
  });

  describe("countCharacters", () => {
    it("counts code points so astral characters count once", () => {
      expect(countCharacters("hello")).toBe(5);
      expect(countCharacters("👍")).toBe(1);
      expect(countCharacters("a👍b")).toBe(3);
    });

    it("returns zero for empty text", () => {
      expect(countCharacters("")).toBe(0);
    });
  });
});
