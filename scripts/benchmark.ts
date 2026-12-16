import { analyze, countTokens } from "../src/core/analyzer.js";
import { writeFileSync } from "node:fs";
import { connectMeter } from "./meter-mcp-read.js";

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
  "https://react.dev/reference/react/hooks",
  "https://docs.aws.amazon.com/AmazonS3/latest/userguide/Welcome.html",
  "https://docs.aws.amazon.com/lambda/latest/dg/welcome.html",
  "https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/concepts.html",
  "https://docs.aws.amazon.com/IAM/latest/UserGuide/introduction.html",
  "https://docs.aws.amazon.com/AWSCloudFormation/latest/UserGuide/Welcome.html",
  "https://docs.aws.amazon.com/apigateway/latest/developerguide/welcome.html",
  "https://docs.aws.amazon.com/bedrock/latest/userguide/what-is-bedrock.html",
  "https://docs.aws.amazon.com/vpc/latest/userguide/what-is-amazon-vpc.html",
  "https://www.bbc.com/news",
  "https://www.bbc.com/news/world",
  "https://www.bbc.com/news/business",
  "https://www.bbc.com/news/technology",
  "https://www.bbc.com/news/science_and_environment",
  "https://www.theguardian.com/world",
  "https://www.theguardian.com/business",
  "https://www.theguardian.com/technology",
  "https://www.theguardian.com/uk-news",
  "https://www.aljazeera.com/news/",
  "https://www.sec.gov/edgar/browse/?CIK=320193&owner=exclude&action=getcompany",
  "https://www.amazon.com/",
  "https://www.amazon.com/dp/B09G9FPHY6",
  "https://store.google.com/category/phones",
  "https://www.bestbuy.com/site/laptops/pc-laptops/abcat0502001.c",
  "https://www.target.com/c/laptop-computers-electronics/-/N-5xt94",
  "https://www.cnet.com/tech/computing/",
  "https://www.tomsguide.com/best-picks/best-laptops",
  "https://www.theverge.com/tech",
  "https://www.techcrunch.com/",
  "https://arstechnica.com/",
  "https://www.cnbc.com/world/",
  "https://edition.cnn.com/business",
  "https://www.apple.com/iphone/",
  "https://www.sec.gov/edgar/searchedgar/companysearch",
  "https://www.npr.org/sections/news/",
  "https://www.washingtonpost.com/",
];

interface BenchmarkRow {
  url: string;
  rawTokens: number;
  fullMarkdownTokens: number;
  twoStepTokens: number;
  bodyRetention: number;
  strategy: "direct-full" | "section-read";
  partial: boolean;
  selectedSections: string[];
  error?: string;
}

async function run(): Promise<void> {
  const rows: BenchmarkRow[] = [];
  for (const url of samples) {
    try {
      const report = await analyze(url);
      const meter = await connectMeter(report);
      try {
        const query = report.sections.slice(0, 2).map(section => section.heading).join(" ") || report.title || url;
        const selected = await meter.twoStep(url, query, 2);
        const mcpTokens = selected.outline.request + selected.outline.response
          + selected.read.request + selected.read.response;
        const directFullPage = report.markdownTokens <= mcpTokens;
        const deliveredText = directFullPage ? report.markdown : selected.text;
        const deliveredTokens = countTokens(deliveredText);
        rows.push({
          url,
          rawTokens: report.rawTokens,
          fullMarkdownTokens: report.markdownTokens,
          twoStepTokens: directFullPage ? report.markdownTokens : mcpTokens,
          bodyRetention: report.markdownTokens === 0 ? 0 : Number((deliveredTokens / report.markdownTokens).toFixed(4)),
          strategy: directFullPage ? "direct-full" : "section-read",
          partial: report.partial,
          selectedSections: directFullPage ? report.sections.map(section => section.id) : selected.sectionIds,
        });
      } finally {
        await meter.close();
      }
    } catch (error) {
      rows.push({
        url,
        rawTokens: 0,
        fullMarkdownTokens: 0,
        twoStepTokens: 0,
        bodyRetention: 0,
        strategy: "section-read",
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

  console.log("| URL | Raw | Markdown | Chosen read | Strategy | Retention |");
  console.log("|---|---:|---:|---:|---|---:|");
  for (const row of rows) {
    console.log(`| ${row.url} | ${row.rawTokens} | ${row.fullMarkdownTokens} | ${row.twoStepTokens} | ${row.strategy} | ${row.bodyRetention} |`);
  }
}

run().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
