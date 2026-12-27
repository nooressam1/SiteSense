import { execFileSync, spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { setTimeout as delay } from "node:timers/promises";

const CONTAINERS = ["sitesense-postgres", "sitesense-redis"];
const DOCKER_DESKTOP_PATH = "C:\\Program Files\\Docker\\Docker\\Docker Desktop.exe";
const DOCKER_WAIT_TIMEOUT_MS = 60_000;
const SERVICE_WAIT_TIMEOUT_MS = 30_000;

function run(cmd, args) {
  execFileSync(cmd, args, { stdio: "ignore" });
}

function isDockerReady() {
  try {
    run("docker", ["info"]);
    return true;
  } catch {
    return false;
  }
}

async function ensureDockerRunning() {
  if (isDockerReady()) return;

  if (process.platform === "win32" && existsSync(DOCKER_DESKTOP_PATH)) {
    console.log("[services] Starting Docker Desktop...");
    const child = spawn(DOCKER_DESKTOP_PATH, [], {
      detached: true,
      stdio: "ignore",
    });
    child.unref();
  } else {
    console.log("[services] Waiting for Docker daemon...");
  }

  const deadline = Date.now() + DOCKER_WAIT_TIMEOUT_MS;
  while (Date.now() < deadline) {
    if (isDockerReady()) {
      console.log("[services] Docker is ready.");
      return;
    }
    await delay(1500);
  }

  throw new Error(
    "Timed out waiting for Docker to start. Please open Docker Desktop and try again.",
  );
}

async function waitForServices() {
  const deadline = Date.now() + SERVICE_WAIT_TIMEOUT_MS;
  while (Date.now() < deadline) {
    try {
      run("docker", ["exec", "sitesense-postgres", "pg_isready"]);
      run("docker", ["exec", "sitesense-redis", "redis-cli", "ping"]);
      return;
    } catch {
      await delay(500);
    }
  }
  throw new Error("Timed out waiting for Postgres and Redis to become ready.");
}

async function main() {
  await ensureDockerRunning();
  console.log(`[services] Ensuring ${CONTAINERS.join(", ")} are running...`);
  execFileSync("docker", ["start", ...CONTAINERS], { stdio: "inherit" });
  await waitForServices();
  console.log("[services] Postgres and Redis are ready.");
}

main().catch((err) => {
  console.error("[services]", err instanceof Error ? err.message : err);
  process.exit(1);
});
