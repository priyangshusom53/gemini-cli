#!/usr/bin/env node

import { GoogleGenAI } from "@google/genai";
import fs from "fs";
import readline from "readline";
import dotenv from "dotenv";
import chalk from "chalk";
import ora from "ora";
import inquirer from "inquirer";
import axios from "axios";
import crypto from "crypto";
import hljs from "highlight.js";

dotenv.config();

const apiKey = process.env.API_KEY;

if (!apiKey) {
  console.log(chalk.red("Missing API_KEY in .env"));
  process.exit(1);
}

const ai = new GoogleGenAI({ apiKey });

const MODEL = "gemini-2.5-flash";

const CACHE_FILE = "cache.json";

if (!fs.existsSync(CACHE_FILE)) {
  fs.writeFileSync(CACHE_FILE, "{}");
}

function loadCache() {
  return JSON.parse(fs.readFileSync(CACHE_FILE));
}

function saveCache(cache) {
  fs.writeFileSync(CACHE_FILE, JSON.stringify(cache, null, 2));
}

function cacheKey(prompt) {
  return crypto.createHash("sha256").update(prompt).digest("hex");
}

function formatResponse(text) {

  const lines = text.split("\n");

  let formatted = "";
  let inCode = false;

  for (const line of lines) {

    if (line.startsWith("```")) {

      inCode = !inCode;
      formatted += chalk.gray(line) + "\n";
      continue;

    }

    if (inCode) {

      try {

        const highlighted = hljs.highlightAuto(line).value;

        formatted += highlighted + "\n";

      } catch {

        formatted += line + "\n";

      }

      continue;

    }

    if (line.startsWith("# ")) {
      formatted += chalk.bold.blue(line) + "\n";
      continue;
    }

    if (line.startsWith("## ")) {
      formatted += chalk.bold.yellow(line) + "\n";
      continue;
    }

    if (line.startsWith("* ")) {
      formatted += chalk.green("• ") + line.slice(2) + "\n";
      continue;
    }

    formatted += line + "\n";

  }

  return formatted;

}

async function askGemini(prompt) {

  const spinner = ora("Generating response...").start();

  try {

    const result = await ai.models.generateContent({
      model: MODEL,
      contents: prompt
    });

    spinner.succeed("Response generated");

    return result.text;

  } catch (err) {

    spinner.fail("Gemini request failed");

    console.error(chalk.red(err.message));

    process.exit(1);

  }

}

async function searchStackOverflow(query) {

  const spinner = ora("Searching StackOverflow...").start();

  try {

    const res = await axios.get(
      "https://api.stackexchange.com/2.3/search/advanced",
      {
        params: {
          order: "desc",
          sort: "relevance",
          q: query,
          site: "stackoverflow"
        }
      }
    );

    spinner.succeed("StackOverflow results found");

    return res.data.items.map(i => i.link);

  } catch {

    spinner.fail("StackOverflow search failed");

    return [];

  }

}

function logChat(prompt, response) {

  if (!fs.existsSync("logs")) fs.mkdirSync("logs");

  const file = `logs/${new Date().toISOString().split("T")[0]}.md`;

  const entry = `
### ${new Date().toISOString()}

**Prompt**

${prompt}

**Response**

${response}

`;

  fs.appendFileSync(file, entry);

}

async function runPrompt(prompt, opts) {

  const cache = loadCache();
  const key = cacheKey(prompt);

  if (cache[key]) {

    console.log(chalk.cyan("\nCached Response:\n"));

    console.log(formatResponse(cache[key]));

    return;

  }

  const text = await askGemini(prompt);

  console.log(chalk.magenta("\nResponse:\n"));

  console.log(formatResponse(text));

  cache[key] = text;

  saveCache(cache);

  if (opts.log) logChat(prompt, text);

  if (opts.so) {

    const links = await searchStackOverflow(prompt);

    if (links.length) {

      console.log(chalk.yellow("\nStackOverflow Links:\n"));

      links.slice(0,5).forEach(l => console.log(l));

    }

  }

}

async function interactive() {

  console.log(chalk.green("Interactive Mode (type exit to quit)\n"));

  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
    prompt: "ai> "
  });

  rl.prompt();

  rl.on("line", async line => {

    if (line.trim() === "exit") process.exit(0);

    await runPrompt(line, { log: true });

    rl.prompt();

  });

}

async function main() {

  const args = process.argv.slice(2);

  if (args.includes("-i")) {
    return interactive();
  }

  const so = args.includes("-s");

  const prompt = args.filter(a => !a.startsWith("-")).join(" ");

  if (!prompt) {

    console.log("Ask a question");

    process.exit(0);

  }

  const { log } = await inquirer.prompt([
    {
      type: "confirm",
      name: "log",
      message: "Log responses?",
      default: true
    }
  ]);

  await runPrompt(prompt, { log, so });

}

main();