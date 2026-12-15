import { analyze, countTokens } from "../src/core/analyzer.js";
import { writeFileSync } from "node:fs";

const samples = [
  "https://developer.mozilla.org/en-US/docs/Web/JavaScript",
  "https://developer.mozilla.org/en-US/docs/Web/CSS",
  "https://developer.mozilla.org/en-US/docs/Web/HTML",
  "https://developer.mozilla.org/en-US/docs/Web/API",
  "https://developer.mozilla.org/en-US/docs/Web/Accessibility",
  "https://developer.mozilla.org/en-US/docs/Web/Performance",
  "https://developer.mozilla.org/en-US/docs/Web/Security",
  "https://developer.mozilla.org/en-US/docs/Learn_web_development",
  "https://react.dev/learn",
  "https://react.dev/reference/react",
  "https://react.dev/reference/react-dom",
  "https://react.dev/learn/thinking-in-react",
  "https://react.dev/learn/state-a-components-memory",
  "https://react.dev/reference/hooks",
  "https://docs.aws.amazon.com/AmazonS3/latest/userguide/Welcome.html",
  "https://docs.aws.amazon.com/lambda/latest/dg/welcome.html",
  "https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/concepts.html",
  "https://docs.aws.amazon.com/IAM/latest/UserGuide/introduction.html",
  "https://docs.aws.amazon.com/AWSCloudFormation/latest/UserGuide/Welcome.html",
  "https://docs.aws.amazon.com/apigateway/latest/developerguide/welcome.html",
  "https://docs.aws.amazon.com/bedrock/latest/userguide/what-is-bedrock.html",
  "https://docs.aws.amazon.com/prescriptive-guidance/latest/choosing-aws-migration-strategy/welcome.html",
  "https://www.bbc.com/news",
  "https://www.bbc.com/news/world",
  "https://www.bbc.com/news/business",
  "https://www.bbc.com/news/technology",
  "https://www.bbc.com/news/science-environment",
  "https://www.reuters.com/world/",
  "https://www.reuters.com/business/",
  "https://www.reuters.com/technology/",
  "https://www.reuters.com/markets/",
  "https://www.reuters.com/world/europe/",
  "https://www.sec.gov/Archives/edgar/data/320193/000032019325000073/aapl-20251231.htm",
  "https://www.amazon.com/",
  "https://www.amazon.com/dp/B09G9FPHY6",
  "https://www.amazon.com/dp/B0CHX1W1XY",
  "https://www.bestbuy.com/site/laptops/pc-laptops/abcat0502001.c",
  "https://www.target.com/c/laptop-computers-electronics/-/N-5xt94",
  "https://www.consumerreports.org/electronics-computers/laptops/",
  "https://www.tomsguide.com/best-picks/best-laptops",
  "https://www.theverge.com/tech",
  "https://www.techcrunch.com/",
  "https://arstechnica.com/",
  "https://www.ft.com/",
  "https://www.wsj.com/",
  "https://www.investor.apple.com/investor-relations/default.aspx",
  "https://www.sec.gov/edgar/searchedgar/companysearch",
  "https://www.nytimes.com/",
  "https://www.washingtonpost.com/",
];

interface BenchmarkRow {
  url: string;
  rawTokens: number;
  fullMarkdownTokens: number;
  twoStepTokens: number;
  bodyRetention: number;
  partial: boolean;
  selectedSections: string[];
  error?: string;
}

async function run(): Promise<void> {
  const rows: BenchmarkRow[] = [];
  for (const url of samples) {
    try {
      const report = await analyze(url);
      const selected = report.sections.slice(0, 2);
      const selectedTokens = selected.reduce((sum, section) => sum + section.tokenCount, 0);
      const selectedText = selected.map(section => section.markdown).join("\n");
      const referenceText = report.sections.map(section => section.markdown).join("\n");
      const referenceTokens = countTokens(referenceText);
      const retainedTokens = countTokens(selectedText);
      rows.push({
        url,
        rawTokens: report.rawTokens,
        fullMarkdownTokens: report.markdownTokens,
        twoStepTokens: countTokens(JSON.stringify({
          title: report.title,
          sections: selected.map(({ id, heading, tokenCount }) => ({ id, heading, tokenCount })),
        })) + selectedTokens,
        bodyRetention: referenceTokens === 0 ? 0 : Number((retainedTokens / referenceTokens).toFixed(4)),
        partial: report.partial,
        selectedSections: selected.map(section => section.id),
      });
    } catch (error) {
      rows.push({
        url,
        rawTokens: 0,
        fullMarkdownTokens: 0,
        twoStepTokens: 0,
        bodyRetention: 0,
        partial: true,
        selectedSections: [],
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }

  writeFileSync("benchmark-results.json", JSON.stringify({
    tokenizer: "o200k_base",
    generatedAt: new Date().toISOString(),
    sampleCount: rows.length,
    successfulCount: rows.filter(row => !row.error).length,
    rows,
  }, null, 2));

  console.log("| URL | Raw | Markdown | 2-Step | Retention |");
  console.log("|---|---:|---:|---:|---:|");
  for (const row of rows) {
    console.log(`| ${row.url} | ${row.rawTokens} | ${row.fullMarkdownTokens} | ${row.twoStepTokens} | ${row.bodyRetention} |`);
  }
}

run().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
