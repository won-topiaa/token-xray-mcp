import { describe, expect, it } from "vitest";
import { auditRubrics, selectCandidatePages, urlsFromPriorHoldout } from "../scripts/freeze-answer-holdout.js";

const categories = ["lookup", "table-or-example", "exception", "multi-fact", "not-in-source"] as const;
const questions = categories.map(category => ({
  category,
  question: `Which facts are required for the ${category} check?`,
  required: [`The required fact for ${category}.`],
  quotes: category === "not-in-source" ? [] : [`A source quote for ${category} fact.`],
}));
const passingReviews = categories.map(category => ({
  category,
  questionSolicitsRequiredFacts: true,
  quotesSupportRequiredFacts: true,
  answerabilityCorrect: true,
  categoryCorrect: true,
  rationale: `The ${category} question and evidence align.`,
}));

describe("holdout rubric audit", () => {
  it("accepts a complete review from a distinct model identity", async () => {
    const reviewer = await auditRubrics(questions, "Frozen source", "author-v1", "reviewer",
      async (model, prompt) => {
        expect(model).toBe("reviewer");
        expect(prompt).toContain("Frozen source");
        return { model: "reviewer-v2", result: { reviews: passingReviews } };
      });

    expect(reviewer).toBe("reviewer-v2");
  });

  it("rejects a rubric that asks for facts absent from its question", async () => {
    const reviews = passingReviews.map(review => review.category === "exception"
      ? { ...review, questionSolicitsRequiredFacts: false, rationale: "The question asks only for the limit." }
      : review);

    await expect(auditRubrics(questions, "Frozen source", "author-v1", "reviewer",
      async () => ({ model: "reviewer-v2", result: { reviews } })))
      .rejects.toThrow(/exception: The question asks only for the limit/);
  });

  it("refuses to accept a review from the author's model identity", async () => {
    await expect(auditRubrics(questions, "Frozen source", "same-model", "reviewer",
      async () => ({ model: "same-model", result: { reviews: passingReviews } })))
      .rejects.toThrow(/Reviewer identity matches author/);
  });
});

describe("candidate URL selection", () => {
  it("selects unseen pages with distinct hosts where possible", () => {
    const pages = selectCandidatePages({ categories: {
      docs: ["https://a.example/old", "https://a.example/new", "https://b.example/doc", "https://c.example/doc"],
      wiki: ["https://wiki.example/one", "https://wiki.example/two", "https://wiki.example/three"],
    } }, new Set(["https://a.example/old"]), 2);

    expect(pages).toEqual([
      { family: "docs", url: "https://a.example/new" },
      { family: "docs", url: "https://b.example/doc" },
      { family: "wiki", url: "https://wiki.example/one" },
      { family: "wiki", url: "https://wiki.example/two" },
    ]);
  });

  it("fails when a category has too few unseen pages", () => {
    expect(() => selectCandidatePages({ categories: { docs: ["https://a.example/doc"] } },
      new Set(["https://a.example/doc"]), 1)).toThrow(/Not enough unseen URLs/);
  });

  it("excludes every URL in a prior frozen holdout", () => {
    const prior = urlsFromPriorHoldout({ pages: [
      { url: "https://a.example/one" },
      { url: "https://b.example/two" },
    ] });
    const selected = selectCandidatePages({ categories: {
      docs: ["https://a.example/one", "https://b.example/two", "https://c.example/new"],
    } }, prior, 1);

    expect(selected).toEqual([{ family: "docs", url: "https://c.example/new" }]);
  });
});
