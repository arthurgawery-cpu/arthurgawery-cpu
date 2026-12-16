import { readFile, writeFile } from "node:fs/promises";

const username = process.env.GITHUB_USERNAME;
const token = process.env.GITHUB_TOKEN;

if (!username || !token) {
  throw new Error("Missing GitHub configuration.");
}

const endpoint = "https://api.github.com/graphql";

async function graphql(query, variables = {}) {
  const response = await fetch(endpoint, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      "User-Agent": "GitHub-Commit-Statistics"
    },
    body: JSON.stringify({ query, variables })
  });

  const result = await response.json();

  if (!response.ok || result.errors?.length) {
    throw new Error(
      result.errors?.map(error => error.message).join("; ") ||
      `GitHub API returned ${response.status}`
    );
  }

  return result.data;
}

async function getCommitCount(from, to) {
  const query = `
    query($login: String!, $from: DateTime!, $to: DateTime!) {
      user(login: $login) {
        contributionsCollection(from: $from, to: $to) {
          totalCommitContributions
        }
      }
    }
  `;

  const data = await graphql(query, {
    login: username,
    from,
    to
  });

  if (!data.user) {
    throw new Error(`GitHub user ${username} was not found.`);
  }

  return data.user.contributionsCollection.totalCommitContributions;
}

async function main() {
  const profile = await graphql(`
    query($login: String!) {
      user(login: $login) {
        createdAt
      }
    }
  `, {
    login: username
  });

  const user = profile.user;

  if (!user) {
    throw new Error("Unable to retrieve GitHub profile.");
  }

  const now = new Date();
  const firstYear = new Date(user.createdAt).getUTCFullYear();
  const currentYear = now.getUTCFullYear();

  let totalCommits = 0;

  for (let year = firstYear; year <= currentYear; year++) {
    const from = `${year}-01-01T00:00:00Z`;

    const to = year === currentYear
      ? now.toISOString()
      : `${year}-12-31T23:59:59Z`;

    totalCommits += await getCommitCount(from, to);
  }

  const sevenDaysAgo = new Date(
    now.getTime() - 7 * 24 * 60 * 60 * 1000
  );

  const weeklyCommits = await getCommitCount(
    sevenDaysAgo.toISOString(),
    now.toISOString()
  );

  const readmePath = "README.md";
  const readme = await readFile(readmePath, "utf8");

  const badge = (label, value) => {
    const encodedLabel = encodeURIComponent(label);

    return `  <img src="https://img.shields.io/badge/${encodedLabel}-${value}-FF3030?style=for-the-badge&labelColor=090909&logo=github&logoColor=white" alt="${label}"/>`;
  };

  const replacement = [
    "<!-- COMMIT_STATS_START -->",
    '<div align="center">',
    badge("TOTAL COMMITS", totalCommits),
    badge("COMMITS LAST 7 DAYS", weeklyCommits),
    "</div>",
    "<!-- COMMIT_STATS_END -->"
  ].join("\n");

  const marker = /<!-- COMMIT_STATS_START -->[\s\S]*?<!-- COMMIT_STATS_END -->/;

  if (!marker.test(readme)) {
    throw new Error("Commit statistics markers were not found in README.md.");
  }

  await writeFile(
    readmePath,
    readme.replace(marker, replacement),
    "utf8"
  );

  console.log(`Total commits: ${totalCommits}`);
  console.log(`Last 7 days: ${weeklyCommits}`);
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
