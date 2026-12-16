import { readFile, writeFile } from "node:fs/promises";

const username = process.env.GITHUB_USERNAME || "arthurgawery-cpu";
const token = process.env.GH_PAT;

if (!token) {
  throw new Error(
    "GH_PAT is missing. Create a repository Actions secret named GH_PAT with a classic Personal Access Token that has the read:user scope."
  );
}

const endpoint = "https://api.github.com/graphql";

async function graphql(query, variables = {}) {
  const response = await fetch(endpoint, {
    method: "POST",
    headers: {
      Authorization: "Bearer " + token,
      "Content-Type": "application/json",
      "User-Agent": "GitHub-Commit-Statistics"
    },
    body: JSON.stringify({ query, variables })
  });

  const payload = await response.json().catch(() => ({}));

  if (!response.ok || payload.errors?.length || !payload.data) {
    const details = payload.errors
      ? payload.errors.map(error => error.message).join("; ")
      : "GitHub GraphQL returned HTTP " + response.status;

    throw new Error("GitHub GraphQL request failed: " + details);
  }

  return payload.data;
}

async function getCommitCount(from, to) {
  const query = [
    "query($login: String!, $from: DateTime!, $to: DateTime!) {",
    "  user(login: $login) {",
    "    contributionsCollection(from: $from, to: $to) {",
    "      totalCommitContributions",
    "    }",
    "  }",
    "}"
  ].join("\n");

  const data = await graphql(query, { login: username, from, to });

  if (!data.user) {
    throw new Error("GitHub user not found: " + username);
  }

  return data.user.contributionsCollection.totalCommitContributions;
}

async function main() {
  const profileQuery = [
    "query($login: String!) {",
    "  user(login: $login) {",
    "    createdAt",
    "  }",
    "}"
  ].join("\n");

  const profile = await graphql(profileQuery, { login: username });
  const createdAt = profile.user && profile.user.createdAt;

  if (!createdAt) {
    throw new Error("Could not read the GitHub account creation date.");
  }

  const now = new Date();
  const firstYear = new Date(createdAt).getUTCFullYear();
  const currentYear = now.getUTCFullYear();

  let totalCommits = 0;

  for (let year = firstYear; year <= currentYear; year += 1) {
    const from = year + "-01-01T00:00:00Z";
    const to = year === currentYear
      ? now.toISOString()
      : year + "-12-31T23:59:59Z";

    totalCommits += await getCommitCount(from, to);
  }

  const sevenDaysAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
  const weeklyCommits = await getCommitCount(
    sevenDaysAgo.toISOString(),
    now.toISOString()
  );

  const readmePath = "README.md";
  const readme = await readFile(readmePath, "utf8");
  const startMarker = "<!-- COMMIT_STATS_START -->";
  const endMarker = "<!-- COMMIT_STATS_END -->";
  const startIndex = readme.indexOf(startMarker);
  const endIndex = readme.indexOf(endMarker);

  if (startIndex === -1 || endIndex === -1 || endIndex <= startIndex) {
    throw new Error("Commit statistics markers are missing or malformed in README.md.");
  }

  function badge(label, value) {
    const encodedLabel = encodeURIComponent(label);
    const encodedValue = encodeURIComponent(String(value));
    const imageUrl =
      "https://img.shields.io/badge/" +
      encodedLabel + "-" +
      encodedValue +
      "-FF3030?style=for-the-badge&labelColor=090909&logo=github&logoColor=white";

    return '  <img src="' + imageUrl + '" alt="' + label + '" />';
  }

  const replacement = [
    startMarker,
    '<div align="center">',
    badge("TOTAL COMMITS", totalCommits),
    badge("COMMITS LAST 7 DAYS", weeklyCommits),
    "</div>",
    endMarker
  ].join("\n");

  const updatedReadme =
    readme.slice(0, startIndex) +
    replacement +
    readme.slice(endIndex + endMarker.length);

  if (updatedReadme !== readme) {
    await writeFile(readmePath, updatedReadme, "utf8");
  }

  console.log("Total commits (public and private): " + totalCommits);
  console.log("Commits in the last 7 days (public and private): " + weeklyCommits);
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
